// Estado compartilhado entre as telas: filtro de ano, busca, ordenação e filtros de trades.
import * as D from './data.js';
import { getSetting, setSetting } from './store.js';
import { acts } from './ui.js';

export const S = {
  year: 'Todos',
  q: '',
  F: { res: '', lvl: '', strat: '', cat: '', photo: '' },   // filtros da aba Trades
  sort: getSetting('tradesSort', 'recent'),                 // 'recent' | 'oldest' | 'best' | 'worst'
  mode: getSetting('tradesMode', 'list'),                   // 'list' | 'gallery'
  cols: getSetting('galleryCols', 1),
  statsTab: getSetting('statsTab', 'resumo'),
};
export const saveMode = () => { setSetting('tradesMode', S.mode); setSetting('galleryCols', S.cols); };
export const clearTradeFilters = () => { S.q = ''; Object.keys(S.F).forEach(k => { S.F[k] = ''; }); };
export const activeFilterCount = () => Object.values(S.F).filter(Boolean).length + (S.sort !== 'recent' ? 1 : 0);

let rerender = () => {};
export const setRerender = f => { rerender = f; };
export const redraw = () => rerender();

let novoGuard = null;
export const setNovoGuard = g => { novoGuard = g; };
export const getNovoGuard = () => novoGuard;

export const filtered = () => (S.year === 'Todos' ? D.trades : D.trades.filter(t => t.date.startsWith(S.year)));

export function yearChips() {
  return `<div class="chips years" role="group" aria-label="Filtrar por ano">${['Todos', ...D.years()].map(y => `<button type="button" class="chip ${y === S.year ? 'on' : ''}" data-act="year" data-y="${y}" aria-pressed="${y === S.year}">${y}</button>`).join('')}</div>`;
}
acts.year = el => { S.year = el.dataset.y; redraw(); };
