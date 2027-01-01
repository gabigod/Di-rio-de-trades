// Ponto de entrada: abas, botão voltar do Android e atualização das telas quando os dados mudam.
import './style.css';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow/latin-700.css';
import { App as CapApp } from '@capacitor/app';
import * as D from './data.js';
import * as P from './photos.js';
import { $ } from './util.js';
import { icon } from './icons.js';
import { acts, back, hasOverlay, closeAllOverlays, closeOverlaysNow, toast } from './ui.js';
import { setRerender, setNovoGuard, getNovoGuard } from './state.js';
import { destroyCharts } from './charts.js';
import { renderPainel } from './views/painel.js';
import { renderTrades, renderNovo } from './views/trades.js';
import { renderStats } from './views/stats.js';
import { renderConfig } from './views/config.js';
import { startDriveBackup } from './driveBackup.js';

const TABS = [
  { k: 'painel', t: 'Painel', i: 'home', r: () => renderPainel() },
  { k: 'trades', t: 'Trades', i: 'list', r: () => renderTrades() },
  { k: 'novo', t: 'Novo trade', i: 'plus', add: true, r: () => renderNovo(go) },
  { k: 'stats', t: 'Stats', i: 'stats', r: () => renderStats() },
  { k: 'ajustes', t: 'Ajustes', i: 'gear', r: () => renderConfig() },
];
let cur = '', navBusy = false;
const scrollByTab = {};

$('#tabbar').innerHTML = TABS.map(t => (t.add
  ? `<button type="button" class="add" data-act="go" data-v="${t.k}" data-tab="${t.k}" aria-label="${t.t}"><span class="fab">${icon('plus', 26)}</span><span class="add-lbl">Novo</span></button>`
  : `<button type="button" data-act="go" data-v="${t.k}" data-tab="${t.k}">${icon(t.i, 22)}<span>${t.t}</span></button>`)).join('');

function paint() {
  const v = $('#view'), y = v.scrollTop;
  destroyCharts();
  v.dataset.view = cur;
  TABS.find(t => t.k === cur).r();
  v.scrollTop = y;
}
export async function go(k, { force = false } = {}) {
  if (navBusy || !TABS.some(t => t.k === k)) return false;
  if (k === 'novo' && cur === 'novo' && !hasOverlay()) return go('painel');
  if (k === cur && !hasOverlay()) {
    const v = $('#view');
    v.scrollTo({ top: 0, behavior: 'smooth' });
    return true;
  }
  navBusy = true;
  try {
    if (hasOverlay()) {
      if (force) closeOverlaysNow();
      else if (!(await closeAllOverlays())) return false;
    }
    if (cur === 'novo' && k !== 'novo' && getNovoGuard()) {
      const g = getNovoGuard();
      if (!force && g.check && !(await g.check())) return false;
      setNovoGuard(null);
      if (g.cleanup) g.cleanup();
    }
    const v = $('#view');
    scrollByTab[cur] = v.scrollTop;
    cur = k;
    document.querySelectorAll('#tabbar [data-tab]').forEach(b => {
      const on = b.dataset.tab === k;
      b.classList.toggle('on', on);
      if (on && !b.classList.contains('add')) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      if (b.classList.contains('add')) b.setAttribute('aria-label', on ? 'Voltar ao Painel' : 'Novo trade');
    });
    paint();
    v.scrollTop = k === 'novo' ? 0 : (scrollByTab[k] || 0);
    return true;
  } finally { navBusy = false; }
}
acts.go = el => go(el.dataset.v);
setRerender(paint);

// as telas se atualizam sozinhas quando os trades mudam (sem derrubar o formulário novo)
let raf = 0;
const refresh = () => { if (cur === 'novo' || raf) return; raf = requestAnimationFrame(() => { raf = 0; paint(); }); };
D.onChange(refresh);

// fotos guardadas no aparelho ganham o endereço assim que aparecem na tela
let hy = 0;
new MutationObserver(() => { if (hy) return; hy = requestAnimationFrame(() => { hy = 0; P.hydrate(document); }); }).observe($('#app'), { childList: true, subtree: true });

window.addEventListener('dt:quota', () => toast('O armazenamento do aparelho está cheio. Salve um backup em Ajustes.', 4500));

// botão voltar do Android: fecha a camada de cima, depois volta ao Painel (com guarda no Novo), depois minimiza
try {
  CapApp.addListener('backButton', () => {
    if (back()) return;
    if (cur !== 'painel') { go('painel'); return; }
    CapApp.minimizeApp();
  });
} catch { /* navegador */ }

P.persistStorage();
startDriveBackup();
go('painel');
setTimeout(() => P.gc(D.usedPhotoIds()), 5000);
window.__app = { D, P, go };
