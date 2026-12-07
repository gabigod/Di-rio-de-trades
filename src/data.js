// Trades do diário. Ficam no aparelho (localStorage); as fotos ficam em photos.js.
import seed from './seed.json';
import seedPhotos from './seedPhotos.json';
import levelSeed from './levelSeed.json';
import { uid } from './util.js';
import { setQuotaHandler, getSetting, setSetting } from './store.js';

const KEY = 'dt:trades';
const LEGACY_ACCOUNT_KEYS = ['dt:accounts', 'dt:payouts', 'dt:expenses', 'dt:adjusts'];

export const DEFAULT_CONF = ['COT', 'Yield', 'Força', 'DXY', 'Varejo', 'Tendência D1'];
export const DEFAULT_TAGS = ['FOMO', 'Entrou cedo', 'Entrou tarde', 'Moveu o stop', 'Fechou antes', 'Risco maior', 'Sem plano'];
export const MOODS = [
  { k: 'calmo', e: '😌', t: 'Calmo' }, { k: 'confiante', e: '😎', t: 'Confiante' },
  { k: 'ansioso', e: '😰', t: 'Ansioso' }, { k: 'cansado', e: '😴', t: 'Cansado' }, { k: 'irritado', e: '😤', t: 'Irritado' },
];
export const EXECUTIONS = [
  { k: 'ok', t: 'Segui o plano' }, { k: 'partial', t: 'Parcial' }, { k: 'bad', t: 'Fora do plano' },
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
// Risco por setup, agora independente de contas: risco normal (%) × multiplicador do setup (%).
export const baseRisk = () => { const v = +getSetting('baseRisk', 1); return v > 0 && v <= 100 ? v : 1; };
export const setupRiskMap = () => getSetting('setupRisk', {});
export const hasSetupRisk = () => [1, 2, 3].some(n => +setupRiskMap()[n] > 0);
export const setupRiskOf = n => { const v = +setupRiskMap()[n]; return v > 0 ? v : n === 3 ? 100 : null; };
export const setupRiskPct = n => { const m = setupRiskOf(n); return m !== null ? +(baseRisk() * m / 100).toFixed(4) : null; };
export const riskLimits = () => ({
  day: Math.max(0, +getSetting('limitDayR', 0) || 0),
  week: Math.max(0, +getSetting('limitWeekR', 0) || 0),
});
export const tradeDraft = () => getSetting('tradeDraft', null);
export const saveDraft = d => setSetting('tradeDraft', d);
export const clearDraft = () => setSetting('tradeDraft', null);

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
/** Remove vínculos antigos de contas de prop firm sem tocar nos dados do trade. */
function cleanTrade(t) {
  const c = { ...t };
  delete c.alloc;
  if (!Array.isArray(c.photos)) c.photos = seedPhotoOf(c);
  if (c.createdAt === undefined) c.createdAt = Date.now();
  return c;
}

function load() {
  let list = null;
  try { const raw = localStorage.getItem(KEY); if (raw) list = JSON.parse(raw); } catch { /* */ }
  let changed = !Array.isArray(list);
  if (!Array.isArray(list)) list = seed;
  list = list.map(t => {
    if ('alloc' in t || !Array.isArray(t.photos) || t.createdAt === undefined) changed = true;
    return cleanTrade(t);
  });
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
  // v0.4: a seção de contas foi removida; limpa só as coleções antigas de contas.
  if (localStorage.getItem('dt:noaccounts') !== '1') {
    LEGACY_ACCOUNT_KEYS.forEach(k => { try { localStorage.removeItem(k); } catch { /* */ } });
    try { localStorage.setItem('dt:noaccounts', '1'); } catch { /* */ }
  }
  if (changed) save(list);
  return list;
}

export let trades = load();
function sort() { trades.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.createdAt || 0) - (b.createdAt || 0))); }
sort();

export const byId = id => trades.find(x => x._id === id);
export function add(t) {
  const rec = cleanTrade({ ...t, _id: uid('t'), createdAt: Date.now() });
  trades.push(rec); sort(); save(); emit(); return rec;
}
export function update(id, patch) { const t = byId(id); if (t) Object.assign(t, cleanTrade({ ...t, ...patch })); sort(); save(); emit(); return t; }
export function remove(id) { trades = trades.filter(x => x._id !== id); save(); emit(); }
/** Recoloca um trade apagado (Desfazer), mantendo id e posição original. */
export function restore(rec) { if (!rec || byId(rec._id)) return; trades.push(cleanTrade(rec)); sort(); save(); emit(); }
export function replaceAll(list) {
  trades = list.map(cleanTrade); sort(); save(); emit();
}

export const years = () => [...new Set(trades.map(t => t.date.slice(0, 4)))].sort().reverse();
export const uniq = f => [...new Set(trades.map(t => (t[f] || '').trim()).filter(Boolean))].sort();
export const countBy = f => { const m = {}; trades.forEach(t => { const k = (t[f] || '').trim(); if (k) m[k] = (m[k] || 0) + 1; }); return m; };
/** Ids de foto usados por trades ou pelo rascunho salvo (para a limpeza não apagar foto do rascunho). */
export const usedPhotoIds = () => new Set([
  ...trades.flatMap(t => (t.photos || []).map(p => p.id)),
  ...((tradeDraft() || {}).photos || []).map(p => p.id),
]);
/** Primeiro link do TradingView que ainda não virou foto. */
export const TV_RE = /tradingview\.com\/x\/([A-Za-z0-9]+)/i;
export const pendingLinks = () => trades.filter(t => (t.photos || []).length === 0 && TV_RE.test(t.link || ''));
