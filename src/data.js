// Trades do diário. Ficam no aparelho (localStorage); as fotos ficam em photos.js.
import seed from './seed.json';
import seedPhotos from './seedPhotos.json';
import levelSeed from './levelSeed.json';
import { uid } from './util.js';
import { setQuotaHandler, getSetting } from './store.js';

const KEY = 'dt:trades';

export const DEFAULT_CONF = ['COT', 'Yield', 'Força', 'DXY', 'Varejo', 'Tendência D1'];
export const DEFAULT_TAGS = ['FOMO', 'Entrou cedo', 'Entrou tarde', 'Moveu o stop', 'Fechou antes', 'Risco maior', 'Sem plano'];
export const MOODS = [
  { k: 'calmo', e: '😌', t: 'Calmo' }, { k: 'confiante', e: '😎', t: 'Confiante' },
  { k: 'ansioso', e: '😰', t: 'Ansioso' }, { k: 'cansado', e: '😴', t: 'Cansado' }, { k: 'irritado', e: '😤', t: 'Irritado' },
];
// Itens "a favor" (v0.2.6 e v0.2.7). Ficam só para mostrar o que já foi marcado nos trades antigos.
export const LEVEL_CHECKS = [
  { k: 'trend', t: 'Tendência a favor' },
  { k: 'zone', t: 'Zona a favor' },
  { k: 'yield', t: 'Yield a favor' },
];
// Qualidade do setup: todo trade já nasce com tendência, zona e yield a favor.
// Cada item marcado como "mais ou menos" desce um setup: nenhum = A, um = B, dois ou três = C.
export const QUAL_ITEMS = [
  { k: 'candle', t: 'Candle contra', n: 'candle contra' },
  { k: 'zone', t: 'Zona', n: 'zona' },
  { k: 'yield', t: 'Yield', n: 'yield' },
];
export const levelFromWeak = n => Math.max(1, 3 - n);
// Risco por setup: quanto do risco normal de cada conta usar (em %). Setup A sem valor conta como 100.
export const setupRiskMap = () => getSetting('setupRisk', {});
export const hasSetupRisk = () => [1, 2, 3].some(n => +setupRiskMap()[n] > 0);
export const setupRiskOf = n => { const v = +setupRiskMap()[n]; return v > 0 ? v : n === 3 ? 100 : null; };
export const weakText = t => (Array.isArray(t.lvlWeak) ? QUAL_ITEMS.filter(i => t.lvlWeak.includes(i.k)).map(i => i.n).join(', ') : '');
export const levelOf = t => (t.level >= 1 && t.level <= 3 ? +t.level : 0);
// nível 3/2/1 aparece como Setup A/B/C
export const LEVEL_NAME = { 3: 'A', 2: 'B', 1: 'C' };
export const setupName = n => (LEVEL_NAME[n] ? `Setup ${LEVEL_NAME[n]}` : '');
export const PHOTO_LABELS = ['Entrada', 'Saída', 'Setup', 'Extra'];

let quotaWarned = false;
setQuotaHandler(() => { if (!quotaWarned) { quotaWarned = true; window.dispatchEvent(new CustomEvent('dt:quota')); } });

const subs = new Set();
export const onChange = fn => { subs.add(fn); return () => subs.delete(fn); };
const emit = () => subs.forEach(f => { try { f(); } catch { /* */ } });

function save(list = trades) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { window.dispatchEvent(new CustomEvent('dt:quota')); }
}

const seedPhotoOf = t => { const sp = seedPhotos[t._id]; return sp ? [{ id: 'tv:' + sp.tv, label: 'Entrada', w: sp.w, h: sp.h }] : []; };

function load() {
  let list = null;
  try { const raw = localStorage.getItem(KEY); if (raw) list = JSON.parse(raw); } catch { /* */ }
  let changed = false;
  if (!Array.isArray(list)) { list = seed.map(s => ({ ...s })); changed = true; }
  for (const t of list) {
    // v0.2: cada trade passa a ter fotos. Os prints do TradingView do histórico já vêm dentro do app.
    if (!Array.isArray(t.photos)) { t.photos = seedPhotoOf(t); changed = true; }
    if (t.createdAt === undefined) { t.createdAt = Date.now(); changed = true; }
  }
  // v0.3: setup A/B/C da Planilha forex (uma vez só; não mexe em trade que já tem setup)
  if (localStorage.getItem('dt:lvlseed') !== '1') {
    const GR = { A: 3, B: 2, C: 1 };
    for (const t of list) {
      if (t.level) continue;
      const lv = levelSeed[`${t.date}|${t.asset}`] || GR[t.grade];
      if (lv) { t.level = lv; changed = true; }
    }
    try { localStorage.setItem('dt:lvlseed', '1'); } catch { /* */ }
  }
  if (changed) save(list);
  return list;
}

export let trades = load();
function sort() { trades.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : (a.createdAt || 0) - (b.createdAt || 0)); }
sort();

export const byId = id => trades.find(x => x._id === id);
export function add(t) {
  t._id = uid('t'); t.createdAt = Date.now(); if (!Array.isArray(t.photos)) t.photos = [];
  trades.push(t); sort(); save(); emit(); return t;
}
export function update(id, patch) { const t = byId(id); if (t) Object.assign(t, patch); sort(); save(); emit(); return t; }
export function remove(id) { trades = trades.filter(x => x._id !== id); save(); emit(); }
export function replaceAll(list) {
  // backups antigos não tinham fotos: os prints do histórico voltam a ser ligados pelo id do trade
  trades = list.map(t => ({ ...t, photos: Array.isArray(t.photos) ? t.photos : seedPhotoOf(t), createdAt: t.createdAt || Date.now() })); sort(); save(); emit();
}
export function touch() { save(); emit(); }

export const years = () => [...new Set(trades.map(t => t.date.slice(0, 4)))].sort().reverse();
export const uniq = f => [...new Set(trades.map(t => (t[f] || '').trim()).filter(Boolean))].sort();
export const countBy = f => { const m = {}; trades.forEach(t => { const k = (t[f] || '').trim(); if (k) m[k] = (m[k] || 0) + 1; }); return m; };
/** Todos os ids de foto que algum trade usa (para limpar o que sobrou no aparelho). */
export const usedPhotoIds = () => new Set(trades.flatMap(t => (t.photos || []).map(p => p.id)));
/** Primeiro link do TradingView que ainda não virou foto. */
export const TV_RE = /tradingview\.com\/x\/([A-Za-z0-9]+)/i;
export const pendingLinks = () => trades.filter(t => (t.photos || []).length === 0 && TV_RE.test(t.link || ''));
