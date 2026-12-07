// Estrutura da interface: avisos, janelas de baixo, páginas por cima das abas e o botão voltar.
import { $, esc } from './util.js';
import { icon } from './icons.js';

// ---------- ações por data-act ----------
export const acts = {};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (el && !el.disabled && acts[el.dataset.act]) acts[el.dataset.act](el, e);
});
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[role="button"][data-act]')) {
    e.preventDefault(); e.target.click();
  }
});

// ---------- aviso rápido (com ação opcional, ex.: Desfazer) ----------
export function toast(msg, ms = 2200, action = null) {
  const t = $('#toast'); if (!t) return;
  t.replaceChildren(document.createTextNode(msg));
  t.classList.toggle('has-action', !!(action && action.label));
  if (action && action.label) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'toast-act'; b.textContent = action.label;
    b.onclick = () => { clearTimeout(toast._t); t.classList.remove('on'); if (action.fn) action.fn(); };
    t.appendChild(b);
  }
  t.classList.toggle('top', stack.length > 0);
  t.classList.add('on');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on'), ms);
}

// ---------- pilha de camadas (para o botão voltar do Android) ----------
const stack = [];
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
function syncLayers() {
  const app = $('#view'), bar = $('#tabbar');
  if (app) app.inert = stack.length > 0;
  if (bar) bar.inert = stack.length > 0;
  stack.forEach((s, i) => { if (s.el) s.el.inert = i < stack.length - 1; });
}
export function pushOverlay(entry) {
  entry.prevFocus = document.activeElement;
  stack.push(entry);
  entry.remove = () => {
    const i = stack.indexOf(entry); if (i >= 0) stack.splice(i, 1);
    syncLayers();
    const pf = entry.prevFocus;
    const canFocus = pf && pf.isConnected && typeof pf.focus === 'function' && (!stack.length || stack[stack.length - 1].el.contains(pf));
    if (canFocus) { try { pf.focus({ preventScroll: true }); } catch { /* */ } }
  };
  syncLayers();
  return entry;
}
/** Roda a proteção contra perda de dados (se houver) antes de fechar. */
export async function requestClose(entry) {
  if (!entry || entry.closed || entry._asking) return false;
  if (entry.beforeClose) {
    entry._asking = true;
    try { if (!(await entry.beforeClose())) return false; } finally { entry._asking = false; }
  }
  entry.close(); return true;
}
/** Fecha a camada de cima. Devolve true imediatamente se havia alguma (a confirmação, quando necessária, segue assíncrona). */
export function back() {
  const top = stack[stack.length - 1];
  if (!top) return false;
  if (top.beforeClose) requestClose(top); else top.close();
  return true;
}
/** Fecha todas as camadas respeitando confirmações; false se o usuário cancelou alguma. */
export async function closeAllOverlays() {
  while (stack.length) { if (!(await requestClose(stack[stack.length - 1]))) return false; }
  return true;
}
export function closeOverlaysNow() { while (stack.length) stack[stack.length - 1].close(); }
export const hasOverlay = () => stack.length > 0;
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && back()) { e.preventDefault(); return; }
  if (e.key !== 'Tab' || !stack.length) return;
  const top = stack[stack.length - 1], els = [...top.el.querySelectorAll(FOCUSABLE)].filter(x => x.offsetParent !== null);
  if (!els.length) return;
  const first = els[0], last = els[els.length - 1];
  if (e.shiftKey && (document.activeElement === first || !top.el.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});

// ---------- janela de baixo ----------
export function openSheet(html, { cls = '', onClose, label = '' } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'modal';
  wrap.innerHTML = `<div class="sheet ${cls}" role="dialog" aria-modal="true"${label ? ` aria-label="${esc(label)}"` : ''} tabindex="-1"><div class="grab"></div><div class="sheet-body">${html}</div></div>`;
  $('#overlays').appendChild(wrap);
  const body = wrap.querySelector('.sheet-body'), sheet = wrap.querySelector('.sheet');
  const h2 = sheet.querySelector('h2'); if (h2 && !label) { h2.id = h2.id || 'sh-' + Math.random().toString(36).slice(2, 7); sheet.setAttribute('aria-labelledby', h2.id); }
  const entry = pushOverlay({
    el: wrap, closed: false,
    close() { if (entry.closed) return; entry.closed = true; entry.remove(); wrap.remove(); if (onClose) onClose(); },
  });
  body.close = entry.close;
  wrap.addEventListener('pointerdown', e => { if (e.target === wrap) requestClose(entry); });
  requestAnimationFrame(() => { if (!entry.closed && !sheet.contains(document.activeElement)) sheet.focus({ preventScroll: true }); });
  return body;
}

/** Pergunta de confirmação com botões grandes. */
export function confirmSheet({ title, text = '', ok = 'Confirmar', cancel = 'Cancelar', danger = false }) {
  return new Promise(res => {
    let answered = false;
    const body = openSheet(`<h2>${esc(title)}</h2>${text ? `<p class="hint" style="margin:-6px 0 16px">${esc(text)}</p>` : ''}
      <div class="btns-r"><button type="button" class="btn ghost" data-c="0">${esc(cancel)}</button><button type="button" class="btn ${danger ? 'danger' : ''}" data-c="1">${esc(ok)}</button></div>`,
      { onClose: () => { if (!answered) res(false); } });
    body.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { answered = true; res(b.dataset.c === '1'); body.close(); });
  });
}

// ---------- página cheia (detalhe ou edição de trade) ----------
export function openPage({ title = '', right = '', cls = '', onClose, beforeClose } = {}) {
  const el = document.createElement('div');
  el.className = 'page ' + cls;
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', title || 'Detalhes');
  el.innerHTML = `<header class="page-top"><button type="button" class="icon-btn" data-pg="back" aria-label="Voltar">${icon('back')}</button><h2 class="page-title">${esc(title)}</h2><div class="page-right">${right}</div></header><div class="page-body"></div>`;
  $('#overlays').appendChild(el);
  const entry = pushOverlay({
    el, beforeClose, closed: false,
    close() { if (entry.closed) return; entry.closed = true; entry.remove(); el.remove(); if (onClose) onClose(); },
  });
  el.querySelector('[data-pg=back]').onclick = () => requestClose(entry);
  const pg = {
    el, close: entry.close, requestClose: () => requestClose(entry),
    body: el.querySelector('.page-body'),
    setTitle: t => { el.querySelector('.page-title').textContent = t; el.setAttribute('aria-label', t || 'Detalhes'); },
    setRight: h => { el.querySelector('.page-right').innerHTML = h; },
  };
  return pg;
}
