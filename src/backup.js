// Backup do Diário: monta e aplica o arquivo completo (trades, ajustes e fotos).
// Extraído de views/config.js para o backup automático usar o mesmo formato sem import circular.
import * as D from './data.js';
import * as P from './photos.js';
import { validISO, todayISO } from './util.js';
import { allSettings, replaceSettings, getSetting } from './store.js';

// Ajustes que são deste aparelho (rascunho, pasta do Drive, status do backup):
// não viajam no arquivo e não são substituídos ao restaurar.
export const isDeviceSetting = k => k === 'tradeDraft' || k === 'lastBackupAt' || k.startsWith('drive');
export const portableSettings = (settings = allSettings()) =>
  Object.fromEntries(Object.entries(settings || {}).filter(([k]) => !isDeviceSetting(k)));

/** Tudo do app num objeto só. Backups antigos com contas continuam sendo lidos (as contas são ignoradas). */
export async function buildBackup(withPhotos) {
  const out = { app: 'diario-de-trades', v: 2, at: new Date().toISOString(), trades: D.trades, settings: portableSettings() };
  if (withPhotos) out.photos = await P.exportPhotos([...D.usedPhotoIds()]);
  return out;
}

const RESULTS = new Set(['OPEN', 'WIN', 'LOSS', 'BE']);
/** Confere se o objeto parece um backup e devolve a prévia (trades, fotos, data). Lança erro claro se não for. */
export function backupPreview(d) {
  const old = Array.isArray(d);
  const trades = old ? d : d && d.trades;
  if (!Array.isArray(trades) || !trades.every(t => t && validISO(t.date) && typeof t.asset === 'string' && t.asset.trim() && RESULTS.has(t.result))) {
    throw new Error('Esse arquivo não parece um backup válido do Diário.');
  }
  const photos = !old && d.photos && typeof d.photos === 'object' ? Object.keys(d.photos).length : 0;
  return { trades: trades.length, photos, at: (!old && d.at) || '' };
}

export async function applyBackup(d) {
  const old = Array.isArray(d);
  backupPreview(d); // valida antes de tocar em qualquer dado
  const trades = old ? d : d.trades;
  let photos = 0;
  if (!old && d.photos && typeof d.photos === 'object') {
    const r = await P.importPhotos(d.photos); photos = r.n;
    trades.forEach(t => (t.photos || []).forEach(p => { if (r.dims[p.id] && !p.w) Object.assign(p, r.dims[p.id]); }));
  }
  D.replaceAll(trades);
  if (!old && d.settings && typeof d.settings === 'object' && !Array.isArray(d.settings)) {
    const safe = portableSettings(d.settings);
    const device = Object.fromEntries(Object.entries(allSettings()).filter(([k]) => isDeviceSetting(k)));
    const lastBackupAt = [getSetting('lastBackupAt', ''), String(d.at || '').slice(0, 10)].filter(Boolean).sort().pop() || '';
    replaceSettings({ ...safe, ...device, ...(lastBackupAt ? { lastBackupAt } : {}) });
  }
  setTimeout(() => P.gc(D.usedPhotoIds()), 600);
  return { trades: trades.length, photos };
}

export const backupName = suffix => `diario-trades-${todayISO()}${suffix}.json`;

// ---------- impressão digital do estado (para o automático saber se algo mudou) ----------
function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') {
    return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  }
  return JSON.stringify(v) ?? 'null';
}
/**
 * Impressão digital barata de trades + ajustes portáteis + ids de fotos usadas.
 * Ajustes do aparelho (status/pasta do Drive, rascunho) ficam de fora: gravar o
 * status do backup não pode disparar outro backup.
 */
export function backupFingerprint(trades, settings, photoIds) {
  const text = stable({ t: trades, s: portableSettings(settings), p: [...(photoIds || [])].sort() });
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 + c, 0x85ebca6b) ^ (h2 >>> 13);
  }
  return `${text.length}:${(h1 >>> 0).toString(16)}:${(h2 >>> 0).toString(16)}`;
}
export const currentFingerprint = () => backupFingerprint(D.trades, allSettings(), D.usedPhotoIds());
