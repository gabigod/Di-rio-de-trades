// Backup automático numa pasta escolhida uma vez (Drive pelo seletor do Android, sem login no app).
// Trade/foto/ajuste mudou -> espera alguns segundos -> grava o backup completo com fotos
// no mesmo arquivo da pasta. O Drive sincroniza quando houver internet.
import { Capacitor, registerPlugin } from '@capacitor/core';
import * as D from './data.js';
import { buildBackup, applyBackup, backupPreview, currentFingerprint } from './backup.js';
import { getSetting, setSetting } from './store.js';

const Native = registerPlugin('DriveBackup');
export const DRIVE_FILE = 'diario-trades-backup.json';
export const SAFETY_FILE = 'diario-trades-antes-de-restaurar.json';
const DEBOUNCE_MS = 4000;
const CHECK_MS = 30000;

export const driveNative = () => { try { return Capacitor.isNativePlatform(); } catch { return false; } };

export function driveState() {
  return {
    native: driveNative(),
    uri: getSetting('driveFolderUri', ''),
    folder: getSetting('driveFolderName', ''),
    auto: getSetting('driveAuto', true) !== false,
    lastAt: getSetting('driveLastAt', ''),
    lastInfo: getSetting('driveLastInfo', null),
    lastError: getSetting('driveLastError', ''),
    busy: running,
  };
}

const notify = () => { try { window.dispatchEvent(new CustomEvent('dt:drive')); } catch { /* */ } };
const plainError = e => {
  const m = String((e && e.message) || e || '');
  if (/permiss|security|denied/i.test(m)) return 'O app perdeu a permissão dessa pasta. Escolha a pasta de novo em Ajustes.';
  if (/não encontr|nao encontr|not found|no such/i.test(m)) return 'Não achei a pasta ou o arquivo de backup. Confira se a pasta ainda existe no Drive.';
  if (/espaço|espaco|quota|full|storage/i.test(m)) return 'Não consegui gravar: pode faltar espaço no Drive ou no aparelho.';
  return m && m.length < 160 && !/[{<>]/.test(m) ? m : 'Não consegui gravar na pasta escolhida. Confira a conexão e tente de novo.';
};

let running = false;
let rerun = false;
let timer = 0;
let started = false;

async function writeVerified(uri, name, text) {
  const bytes = new TextEncoder().encode(text).length;
  const r = await Native.writeFile({ uri, name, content: text });
  if (!r || +r.bytes !== bytes) throw new Error('A gravação na pasta não confirmou o tamanho do arquivo. Tente de novo.');
  return bytes;
}

/** Grava o backup agora. Com force=false, pula se nada mudou desde o último nesta mesma pasta. */
export async function runDriveBackup({ force = false } = {}) {
  const uri = getSetting('driveFolderUri', '');
  if (!driveNative() || !uri) return { skipped: true };
  if (running) { rerun = true; return { queued: true }; }
  const fp = currentFingerprint();
  if (!force && getSetting('driveLastUri', '') === uri && getSetting('driveLastFingerprint', '') === fp) {
    return { skipped: true };
  }
  running = true; notify();
  try {
    const backup = await buildBackup(true);
    const bytes = await writeVerified(uri, DRIVE_FILE, JSON.stringify(backup));
    setSetting('driveLastUri', uri);
    setSetting('driveLastFingerprint', fp);
    setSetting('driveLastAt', new Date().toISOString());
    setSetting('driveLastInfo', { trades: backup.trades.length, photos: Object.keys(backup.photos || {}).length, bytes });
    setSetting('driveLastError', '');
    setSetting('lastBackupAt', new Date().toISOString().slice(0, 10));
    return { ok: true, trades: backup.trades.length, photos: Object.keys(backup.photos || {}).length, bytes };
  } catch (e) {
    setSetting('driveLastError', plainError(e));
    throw new Error(plainError(e));
  } finally {
    running = false; notify();
    if (rerun) { rerun = false; scheduleDriveBackup(1000); }
  }
}

export function scheduleDriveBackup(delay = DEBOUNCE_MS) {
  const st = driveState();
  if (!st.native || !st.uri || !st.auto) return;
  clearTimeout(timer);
  timer = setTimeout(() => { runDriveBackup().catch(() => { /* erro fica no status */ }); }, delay);
}

/** Liga os gatilhos: mudança nos trades, checagem leve periódica e esconder a tela. */
export function startDriveBackup() {
  if (started || !driveNative()) return;
  started = true;
  D.onChange(() => scheduleDriveBackup());
  setInterval(() => {
    const st = driveState();
    if (!st.uri || !st.auto || running) return;
    if (getSetting('driveLastUri', '') !== st.uri || getSetting('driveLastFingerprint', '') !== currentFingerprint()) {
      scheduleDriveBackup(1500);
    }
  }, CHECK_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return;
    const st = driveState();
    if (!st.uri || !st.auto) return;
    if (getSetting('driveLastUri', '') !== st.uri || getSetting('driveLastFingerprint', '') !== currentFingerprint()) {
      runDriveBackup().catch(() => { /* erro fica no status */ });
    }
  });
  // Ao abrir: se algo mudou desde o último backup (ou nunca houve nesta pasta), grava.
  scheduleDriveBackup(2500);
}

/** Abre o seletor de pasta; escolhida, liga o automático e faz o primeiro backup. Cancelar não é erro. */
export async function pickDriveFolder() {
  const r = await Native.pickFolder();
  if (!r || r.cancelled || !r.uri) return { cancelled: true };
  setSetting('driveFolderUri', r.uri);
  setSetting('driveFolderName', r.name || 'Pasta escolhida');
  setSetting('driveAuto', true);
  setSetting('driveLastError', '');
  // Pasta nova não herda prova de envio da antiga: força o primeiro backup nela.
  setSetting('driveLastUri', '');
  setSetting('driveLastFingerprint', '');
  notify();
  await runDriveBackup({ force: true });
  return { ok: true, folder: r.name || 'Pasta escolhida' };
}

export function setDriveAuto(on) {
  setSetting('driveAuto', !!on);
  notify();
  if (on) scheduleDriveBackup(1000);
}

/** Lê o backup da pasta e devolve { data, preview } para a tela confirmar antes de restaurar. */
export async function readDriveBackup() {
  const uri = getSetting('driveFolderUri', '');
  if (!uri) throw new Error('Escolha a pasta do Drive primeiro.');
  let r;
  try { r = await Native.readFile({ uri, name: DRIVE_FILE }); }
  catch (e) { throw new Error(plainError(e)); }
  let data;
  try { data = JSON.parse(r.content); }
  catch { throw new Error('O arquivo de backup da pasta está ilegível.'); }
  return { data, preview: backupPreview(data) };
}

/**
 * Restaura o backup lido: antes grava o estado atual em SAFETY_FILE na mesma pasta
 * (verificado por tamanho); se essa gravação falhar, não restaura nada.
 */
export async function restoreDriveBackup(data) {
  const uri = getSetting('driveFolderUri', '');
  if (!uri) throw new Error('Escolha a pasta do Drive primeiro.');
  backupPreview(data);
  const current = await buildBackup(true);
  try { await writeVerified(uri, SAFETY_FILE, JSON.stringify(current)); }
  catch (e) { throw new Error('Não consegui guardar a cópia do estado atual na pasta, então não restaurei nada. ' + plainError(e)); }
  const r = await applyBackup(data);
  setSetting('driveLastError', '');
  // O arquivo da pasta já é este estado: não sobrescrever até algo mudar de verdade.
  setSetting('driveLastUri', uri);
  setSetting('driveLastFingerprint', currentFingerprint());
  notify();
  return r;
}
