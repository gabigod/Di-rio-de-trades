// Aba Trades: lista, galeria de fotos, filtros visíveis, detalhe do trade, fechamento e edição.
import * as D from '../data.js';
import * as A from '../analytics.js';
import * as P from '../photos.js';
import { $, esc, fmtR, fmtDate, fmtDateFull, fmtDMY, fmtTime, rCls, pct, MONF, clamp, daysBetween, sum, todayISO } from '../util.js';
import { icon } from '../icons.js';
import { acts, toast, openSheet, openPage, confirmSheet } from '../ui.js';
import { openLightbox } from '../lightbox.js';
import { S, saveMode, filtered, yearChips, clearTradeFilters, activeFilterCount, setNovoGuard } from '../state.js';
import { setSetting } from '../store.js';
import { formHTML, bindForm, closingState } from './form.js';

const dirName = d => (d === 'BUY' ? 'Compra' : d === 'SELL' ? 'Venda' : '');
const price = v => String(v).replace('.', ',');
const resCls = t => (t.result === 'OPEN' ? 'o' : t.result === 'WIN' ? 'w' : t.result === 'LOSS' ? 'l' : 'b');
const openDays = t => Math.max(0, daysBetween(t.openDate || t.date, todayISO()));
const rrText = t => { const rr = A.plannedRR(t); return rr !== null && rr > 0 ? `1 : ${price(Math.round(rr * 100) / 100)}` : ''; };

// ---------- peças compartilhadas ----------
export function thumbCell(t) {
  const p = (t.photos || [])[0];
  if (p) return `<div class="tc has ${resCls(t)}" data-act="photo" data-id="${esc(t._id)}" data-i="0">${P.imgTag(p, { thumb: true, alt: `${t.asset} ${fmtDate(t.date)}` })}${t.photos.length > 1 ? `<span class="tc-n">${t.photos.length}</span>` : ''}</div>`;
  return `<div class="tc ${resCls(t)}">${t.result === 'OPEN' ? icon('clock', 18) : `<b>${t.result === 'WIN' ? 'W' : t.result === 'LOSS' ? 'L' : 'BE'}</b>`}</div>`;
}
export function tradeRow(t) {
  const r = +t.r || 0, open = A.isOpen(t), rr = open ? rrText(t) : '';
  return `<div class="trow" role="button" tabindex="0" data-act="trade" data-id="${esc(t._id)}">
    ${thumbCell(t)}
    <div class="mid"><div class="a">${esc(t.asset)}${t.dir ? `<span class="dir ${t.dir === 'BUY' ? 'buy' : 'sell'}">${dirName(t.dir)}</span>` : ''}</div>
      <div class="b2">${open ? `<span class="open-tag">há ${openDays(t)}d</span>` : ''}${D.levelOf(t) ? `<span class="lvb l${D.levelOf(t)}">${D.LEVEL_NAME[D.levelOf(t)]}</span>` : ''}${esc(t.strategy || 'Sem estratégia')}${t.category ? `<i class="sep"></i>${esc(t.category)}` : ''}</div></div>
    <div class="r">${open
      ? `<div class="rr open-lbl">Em aberto</div><div class="dt num">${rr || fmtDate(t.date)}</div>`
      : `<div class="rr num ${rCls(r)}">${fmtR(r)}</div><div class="dt num">${fmtDate(t.date)}</div>`}</div>
  </div>`;
}
function galleryCard(t, cols) {
  const p = t.photos[0], r = +t.r || 0, open = A.isOpen(t);
  const ar = cols === 2 ? 1.5 : p.w && p.h ? clamp(p.w / p.h, 1.25, 2.2) : 1.85;
  return `<article class="gc c${cols}" role="button" tabindex="0" data-act="trade" data-id="${esc(t._id)}">
    <div class="gc-ph" style="aspect-ratio:${ar.toFixed(3)}" data-act="photo" data-id="${esc(t._id)}" data-i="0">${P.imgTag(p, { thumb: cols === 2, alt: `${t.asset} ${fmtDate(t.date)}` })}
      <span class="gc-r num ${resCls(t)}">${open ? 'Aberto' : fmtR(r)}</span>${t.photos.length > 1 ? `<span class="gc-n">${icon('image', 13)}${t.photos.length}</span>` : ''}</div>
    <div class="gc-m"><div class="gc-a"><b>${esc(t.asset)}</b>${t.dir ? `<span class="dir ${t.dir === 'BUY' ? 'buy' : 'sell'}">${dirName(t.dir)}</span>` : ''}</div><span class="num">${fmtDate(t.date)}</span></div>
    ${cols === 1 ? `<div class="gc-s">${D.levelOf(t) ? `<span class="lvb l${D.levelOf(t)}">${D.LEVEL_NAME[D.levelOf(t)]}</span>` : ''}${esc(t.strategy || '')}</div>` : ''}
  </article>`;
}

// ---------- filtros e ordenação ----------
const SORTS = [['recent', 'Recentes'], ['oldest', 'Antigos'], ['best', 'Maior R'], ['worst', 'Menor R']];
function applyFilters(list) {
  const q = S.q.trim().toLowerCase(), F = S.F;
  const out = list.filter(t => {
    if (q) {
      const mood = (D.MOODS.find(m => m.k === t.mood) || {}).t || '';
      const setup = D.levelOf(t) ? D.setupName(D.levelOf(t)) : '';
      const hay = [t.asset, t.strategy, t.category, t.result, t.result === 'WIN' ? 'ganho win' : t.result === 'LOSS' ? 'perda loss' : t.result === 'OPEN' ? 'aberto andamento' : 'empate be',
        t.notes, t.date, fmtDateFull(t.date), setup, mood, dirName(t.dir), ...(t.conf || []), ...(t.tags || [])].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (F.res && t.result !== F.res) return false;
    if (F.lvl && String(D.levelOf(t)) !== F.lvl) return false;
    if (F.strat && t.strategy !== F.strat) return false;
    if (F.cat && t.category !== F.cat) return false;
    if (F.photo === 'with' && !(t.photos || []).length) return false;
    if (F.photo === 'without' && (t.photos || []).length) return false;
    return true;
  });
  const ts = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.createdAt || 0) - (b.createdAt || 0));
  const vBest = t => (A.isOpen(t) ? -Infinity : (+t.r || 0)), vWorst = t => (A.isOpen(t) ? Infinity : (+t.r || 0));
  if (S.sort === 'oldest') return out.sort(ts);
  if (S.sort === 'best') return out.sort((a, b) => (vBest(b) - vBest(a)) || -ts(a, b));
  if (S.sort === 'worst') return out.sort((a, b) => (vWorst(a) - vWorst(b)) || -ts(a, b));
  return out.sort((a, b) => -ts(a, b));
}
const filterLabel = (k, v) => ({
  res: { OPEN: 'Em aberto', WIN: 'Ganho', LOSS: 'Perda', BE: 'Empate' }[v] || v,
  lvl: { 3: 'Setup A', 2: 'Setup B', 1: 'Setup C', 0: 'Sem setup' }[v] || v,
  photo: v === 'with' ? 'Com foto' : 'Sem foto',
  strat: `Estratégia: ${v}`,
  cat: `Categoria: ${v}`,
}[k] || v);

// ---------- aba ----------
export function renderTrades() {
  $('#view').innerHTML = `
    <header class="top"><div><h1>Trades</h1><p class="sub" id="tr-sub"></p></div>
      <button type="button" class="icon-btn" data-act="go" data-v="novo" aria-label="Novo trade">${icon('plus')}</button></header>
    ${yearChips()}
    <div class="sbar">
      <div class="search">${icon('search', 18)}<input id="tq" aria-label="Buscar trades" placeholder="Ativo, setup, estratégia, nota" value="${esc(S.q)}" autocomplete="off">
        <button type="button" class="search-x" data-act="t-qclear" aria-label="Limpar busca" ${S.q ? '' : 'hidden'}>${icon('x', 15)}</button></div>
      <button type="button" class="icon-btn sq" data-act="t-filter" aria-label="Filtros e ordenação">${icon('sliders')}<b class="badge" id="tr-badge" hidden></b></button>
    </div>
    <div class="active-bar" id="tr-active"></div>
    <div class="seg2" id="tr-mode" role="group" aria-label="Modo de visualização">
      <button type="button" data-act="t-mode" data-m="list" class="${S.mode === 'list' ? 'on' : ''}">${icon('rows', 18)}Lista</button>
      <button type="button" data-act="t-mode" data-m="gallery" class="${S.mode === 'gallery' ? 'on' : ''}">${icon('image', 18)}Galeria</button>
    </div>
    <div id="tr-list"></div>`;
  let t0; $('#tq').oninput = e => {
    S.q = e.target.value;
    $('.search-x').hidden = !S.q;
    paintActive(); clearTimeout(t0); t0 = setTimeout(fill, 150);
  };
  fill();
}
function paintActive() {
  const bar = $('#tr-active'); if (!bar) return;
  const chips = [];
  if (S.q.trim()) chips.push(`<button type="button" class="fchip" data-act="t-qclear">Busca: “${esc(S.q.trim())}” ${icon('x', 13)}</button>`);
  Object.entries(S.F).forEach(([k, v]) => { if (v) chips.push(`<button type="button" class="fchip" data-act="t-unfilter" data-k="${k}">${esc(filterLabel(k, v))} ${icon('x', 13)}</button>`); });
  if (S.sort !== 'recent') chips.push(`<button type="button" class="fchip" data-act="t-unsort">Ordem: ${esc((SORTS.find(x => x[0] === S.sort) || [])[1] || S.sort)} ${icon('x', 13)}</button>`);
  bar.innerHTML = chips.length ? chips.join('') + (chips.length > 1 ? `<button type="button" class="link fchip-clear" data-act="t-clear">Limpar tudo</button>` : '') : '';
  bar.hidden = !chips.length;
  const b = $('#tr-badge'), n = activeFilterCount(); if (b) { b.hidden = !n; b.textContent = n; }
}
function fill() {
  const box = $('#tr-list'); if (!box) return;
  const base = filtered(), list = applyFilters(base);
  const gallery = S.mode === 'gallery';
  const shown = gallery ? list.filter(t => (t.photos || []).length) : list;
  const total = sum(list.filter(t => !A.isOpen(t)), t => +t.r || 0), nOpen = list.filter(A.isOpen).length;
  $('#tr-sub').innerHTML = `${list.length} ${list.length === 1 ? 'trade' : 'trades'}${nOpen ? ` · ${nOpen} aberto${nOpen > 1 ? 's' : ''}` : ''}<i class="sep"></i><span class="${rCls(total)}">${fmtR(total)}</span>`;
  paintActive(); $$mode();
  if (!shown.length) {
    const hasAny = filtered().length > 0;
    box.innerHTML = `<div class="card empty">${list.length ? 'Nenhum trade com foto nesse filtro.' : hasAny ? 'Nenhum trade encontrado.' : 'Seus trades registrados aparecem aqui.'}
      ${activeFilterCount() || S.q ? '<button type="button" class="btn ghost sm" data-act="t-clear" style="margin-top:12px">Limpar filtros</button>' : !hasAny ? '<button type="button" class="btn sm" data-act="go" data-v="novo" style="margin-top:12px">Registrar primeiro trade</button>' : ''}</div>`;
    return;
  }
  const cols = S.cols === 2 ? 2 : 1;
  const renderItems = ts => (gallery ? `<div class="gal c${cols}">${ts.map(t => galleryCard(t, cols)).join('')}</div>` : `<div class="card list">${ts.map(tradeRow).join('')}</div>`);
  if (S.sort === 'best' || S.sort === 'worst') {
    box.innerHTML = `<h4 class="mh"><span>${S.sort === 'best' ? 'Maiores resultados primeiro' : 'Piores resultados primeiro'}</span><em class="num ${rCls(total)}">${fmtR(total)}</em></h4>${renderItems(shown)}`;
  } else {
    const months = new Map();
    shown.forEach(t => { const k = t.date.slice(0, 7); if (!months.has(k)) months.set(k, []); months.get(k).push(t); });
    box.innerHTML = [...months.entries()].map(([k, ts]) => {
      const s = sum(ts.filter(t => !A.isOpen(t)), t => +t.r || 0);
      return `<h4 class="mh"><span>${MONF[+k.slice(5) - 1]} ${k.slice(0, 4)}</span><em class="num ${rCls(s)}">${fmtR(s)}</em></h4>${renderItems(ts)}`;
    }).join('');
  }
  if (gallery && list.length > shown.length) box.insertAdjacentHTML('beforeend', `<p class="hint center">${list.length - shown.length} ${list.length - shown.length === 1 ? 'trade sem foto não aparece' : 'trades sem foto não aparecem'} na galeria.</p>`);
  P.hydrate(box);
}
function $$mode() {
  document.querySelectorAll('#tr-mode button').forEach(b => { const on = b.dataset.m === S.mode; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  let c = $('#tr-cols'); const bar = document.querySelector('.sbar');
  if (S.mode === 'gallery' && bar) {
    if (!c) { c = document.createElement('button'); c.type = 'button'; c.id = 'tr-cols'; c.className = 'icon-btn sq'; c.dataset.act = 't-cols'; bar.appendChild(c); }
    c.setAttribute('aria-label', S.cols === 2 ? 'Uma coluna de fotos' : 'Duas colunas de fotos');
    c.innerHTML = icon(S.cols === 2 ? 'rows' : 'grid');
  } else if (c) c.remove();
}
function refreshListTop() { const inp = $('#tq'); if (inp) { inp.value = S.q; $('.search-x').hidden = !S.q; } fill(); }
acts['t-mode'] = el => { S.mode = el.dataset.m; saveMode(); fill(); };
acts['t-cols'] = () => { S.cols = S.cols === 2 ? 1 : 2; saveMode(); fill(); };
acts['t-clear'] = () => { clearTradeFilters(); S.sort = 'recent'; setSetting('tradesSort', S.sort); refreshListTop(); };
acts['t-qclear'] = () => { S.q = ''; refreshListTop(); };
acts['t-unfilter'] = el => { S.F[el.dataset.k] = ''; fill(); };
acts['t-unsort'] = () => { S.sort = 'recent'; setSetting('tradesSort', S.sort); fill(); };
acts['t-filter'] = () => {
  const base = filtered();
  const cntRes = v => base.filter(t => t.result === v).length;
  const strats = Object.entries(D.countBy('strategy')).sort((a, b) => b[1] - a[1]).map(x => [x[0], x[0], base.filter(t => t.strategy === x[0]).length]);
  const cats = D.uniq('category').map(c => [c, c, base.filter(t => t.category === c).length]);
  let tempSort = S.sort;
  const body = openSheet('<div id="flt"></div>', { label: 'Filtros e ordenação' });
  const draw = () => {
    const grp = (title, key, opts) => `<div class="fld"><span>${title}</span><div class="qchips pick">${opts.map(([v, l, n]) => `<button type="button" class="${S.F[key] === v ? 'on' : ''}" data-k="${key}" data-v="${esc(v)}">${esc(l)}${n !== undefined && v ? ` <small class="cnt">${n}</small>` : ''}</button>`).join('')}</div></div>`;
    body.querySelector('#flt').innerHTML = `<h2>Filtros e ordenação</h2>
      <div class="fld"><span>Ordenar por</span><div class="seg seg4">${SORTS.map(([v, l]) => `<button type="button" class="c ${tempSort === v ? 'on' : ''}" data-sort="${v}">${l}</button>`).join('')}</div></div>
      ${grp('Situação', 'res', [['', 'Todos'], ['OPEN', 'Em aberto', cntRes('OPEN')], ['WIN', 'Ganho', cntRes('WIN')], ['LOSS', 'Perda', cntRes('LOSS')], ['BE', 'Empate', cntRes('BE')]])}
      ${grp('Setup', 'lvl', [['', 'Todos'], ['3', 'Setup A'], ['2', 'Setup B'], ['1', 'Setup C'], ['0', 'Sem setup']])}
      ${grp('Fotos', 'photo', [['', 'Todos'], ['with', 'Com foto'], ['without', 'Sem foto']])}
      ${strats.length ? grp('Estratégia', 'strat', [['', 'Todas'], ...strats]) : ''}
      ${cats.length ? grp('Categoria', 'cat', [['', 'Todas'], ...cats]) : ''}
      <div class="btns-r"><button type="button" class="btn ghost" id="flt-clear">Limpar</button><button type="button" class="btn" id="flt-ok">Ver trades</button></div>`;
    body.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { S.F[b.dataset.k] = b.dataset.v; draw(); fill(); });
    body.querySelectorAll('[data-sort]').forEach(b => b.onclick = () => { tempSort = b.dataset.sort; S.sort = tempSort; setSetting('tradesSort', S.sort); draw(); fill(); });
    body.querySelector('#flt-clear').onclick = () => { Object.keys(S.F).forEach(k => { S.F[k] = ''; }); draw(); fill(); };
    body.querySelector('#flt-ok').onclick = () => body.close();
  };
  draw();
};
acts.photo = el => {
  const t = D.byId(el.dataset.id); if (!t || !(t.photos || []).length) return;
  openLightbox(t.photos, +el.dataset.i || 0, { title: `${t.asset} · ${fmtDate(t.date)}` });
};
acts.trade = el => openTradeDetail(el.dataset.id);

// ---------- detalhe ----------
const fact = (k, v) => (v ? `<div class="fact"><span>${k}</span><b>${v}</b></div>` : '');
function detailHTML(t) {
  const r = +t.r || 0, ph = t.photos || [], open = A.isOpen(t);
  const has = k => t[k] !== undefined && t[k] !== null && t[k] !== '';
  const rr = A.plannedRR(t);
  const start = t.openDate || (open ? t.date : '');
  const end = open ? todayISO() : t.date;
  const dur = start && end >= start ? daysBetween(start, end) : null;
  const mood = D.MOODS.find(m => m.k === t.mood), exec = D.EXECUTIONS.find(x => x.k === t.exec);
  const left = has('mfe') && t.result === 'WIN' && +t.mfe > r ? +t.mfe - r : 0;
  const hasLink = D.TV_RE.test(t.link || '');
  const lv = D.levelOf(t), sug = lv ? D.setupRiskPct(lv) : null;
  const photos = ph.length
    ? `<div class="pcar" id="pcar">${ph.map((x, i) => `<figure class="pslide" role="button" tabindex="0" data-act="photo" data-id="${esc(t._id)}" data-i="${i}">${P.imgTag(x, { alt: `${x.label || 'Foto'} de ${t.asset}` })}<figcaption>${esc(x.label || 'Foto')}</figcaption></figure>`).join('')}</div>
       ${ph.length > 1 ? `<div class="pdots">${ph.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</div>` : ''}`
    : `<div class="no-photo">${icon('image', 30)}<p>${hasLink ? 'Esse trade tem um link do TradingView, mas ainda não virou foto.' : 'Sem foto neste trade.'}</p>
         ${hasLink ? `<button type="button" class="btn ghost sm" data-act="t-getlink" data-id="${esc(t._id)}">Baixar o print do link</button>` : `<button type="button" class="btn ghost sm" data-act="t-edit" data-id="${esc(t._id)}">Adicionar foto</button>`}</div>`;
  const setupNote = D.weakText(t) ? `mais ou menos: ${D.weakText(t)}` : (t.lvlChk || []).map(k => (D.LEVEL_CHECKS.find(c => c.k === k) || {}).t).filter(Boolean).join(', ');
  const planFact = rr !== null && rr > 0
    ? `1 : ${price(Math.round(rr * 100) / 100)}${!open && rr > 0 ? `<small>${pct(r / rr * 100, 0)} do plano</small>` : ''}` : '';
  const riskFact = has('riskPct')
    ? `${pct(t.riskPct, 2)}${sug !== null ? `<small class="${+t.riskPct > sug * 1.1 ? 'neg' : 'pos'}">sug. ${pct(sug, 2)}</small>` : ''}` : '';
  const facts = [
    fact('Estratégia', esc(t.strategy || '')), fact('Categoria', esc(t.category || '')),
    fact(open ? 'Tempo em aberto' : 'Abriu em', start ? `${open ? `${dur ?? 0} ${(dur ?? 0) === 1 ? 'dia' : 'dias'}` : fmtDMY(start)}${!open && dur !== null ? ` <small>(${dur} ${dur === 1 ? 'dia' : 'dias'})</small>` : ''}${open ? `<small>desde ${fmtDMY(start)}</small>` : ''}` : ''),
    fact('Entrada', has('entry') ? price(t.entry) : ''), fact('Stop', has('stop') ? price(t.stop) : ''),
    fact('Alvo', has('target') ? price(t.target) : ''), !open ? fact('Saída', has('exit') ? price(t.exit) : '') : '',
    fact('R:R planejado', planFact),
    !open ? fact('Chegou a', has('mfe') ? `${fmtR(+t.mfe)}${left > 0.05 ? ` <small>deixou ${price(Math.round(left * 10) / 10)}R</small>` : ''}` : '') : '',
    fact('Setup', lv ? `${D.setupName(lv)}${setupNote ? `<small style="display:block;margin:3px 0 0">${esc(setupNote)}</small>` : ''}` : ''),
    fact('Risco usado', riskFact),
    fact('Execução', exec ? `<span class="${exec.k === 'ok' ? 'pos' : exec.k === 'bad' ? 'neg' : ''}">${exec.t}</span>` : ''),
    fact('Estado', mood ? `${mood.e} ${mood.t}` : ''), fact('Qualidade (antigo)', t.grade ? esc(t.grade) : ''),
  ].join('');
  return `
    <section class="d-photos">${photos}</section>
    <section class="d-head">
      <div><div class="d-asset">${esc(t.asset)}${t.dir ? `<span class="dir ${t.dir === 'BUY' ? 'buy' : 'sell'}">${dirName(t.dir)}</span>` : ''}</div>
        <div class="d-date">${open ? `Entrada em ${fmtDMY(start)}` : fmtDMY(t.date)}<i class="sep"></i><span class="res ${resCls(t)}">${open ? 'Em aberto' : t.result === 'BE' ? 'Empate' : t.result === 'WIN' ? 'Ganho' : 'Perda'}</span></div></div>
      ${open ? `<div class="d-open-r"><b class="num">${rrText(t) || '—'}</b><span>R:R planejado</span></div>` : `<div class="d-r num ${rCls(r)}">${fmtR(r)}</div>`}
    </section>
    ${open ? `<section class="card open-close-card"><div><b>Posição em andamento</b><p class="hint">Ao fechar, informe o resultado em R ou o preço de saída.</p></div><button type="button" class="btn sm" data-act="t-close" data-id="${esc(t._id)}">Fechar trade</button></section>` : ''}
    ${facts ? `<section class="facts">${facts}</section>` : ''}
    ${(t.conf || []).length || (t.tags || []).length ? `<section class="card"><h3>Marcações</h3>
      ${(t.conf || []).length ? `<div class="tag-lbl">A favor</div><div class="tagrow">${t.conf.map(c => `<button type="button" class="tag good" data-act="t-search" data-q="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
      ${(t.tags || []).length ? `<div class="tag-lbl">Erros e desvios</div><div class="tagrow">${t.tags.map(c => `<button type="button" class="tag bad" data-act="t-search" data-q="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}</section>` : ''}
    ${t.notes ? `<section class="card"><h3>Notas</h3><p class="notes">${esc(t.notes)}</p></section>` : ''}
    <div class="btns-r pg-actions"><button type="button" class="btn danger" data-act="t-del" data-id="${esc(t._id)}">${icon('trash', 18)}Apagar</button><button type="button" class="btn" data-act="${open ? 't-close' : 't-edit'}" data-id="${esc(t._id)}">${icon(open ? 'check' : 'edit', 18)}${open ? 'Fechar trade' : 'Editar'}</button></div>`;
}
export function openTradeDetail(id) {
  let off = () => {};
  const pg = openPage({
    title: '', cls: 'detail', onClose: () => off(),
    right: `<button type="button" class="icon-btn" data-act="t-edit" data-id="${esc(id)}" aria-label="Editar trade">${icon('edit', 19)}</button>`,
  });
  const render = () => {
    const t = D.byId(id); if (!t) { pg.close(); return; }
    pg.setTitle(t.asset);
    const y = pg.body.scrollTop;
    pg.body.innerHTML = detailHTML(t); pg.body.scrollTop = y;
    P.hydrate(pg.body);
    const car = pg.body.querySelector('#pcar');
    if (car) car.onscroll = () => {
      const slide = car.querySelector('.pslide'), step = slide ? slide.offsetWidth + 10 : car.clientWidth;
      const i = Math.round(car.scrollLeft / step);
      pg.body.querySelectorAll('.pdots i').forEach((d, k) => d.classList.toggle('on', k === i));
    };
  };
  off = D.onChange(render);
  render();
}
acts['t-search'] = el => {
  clearTradeFilters(); S.q = el.dataset.q || '';
  acts.go({ dataset: { v: 'trades' } });
};
acts['t-edit'] = el => openTradeEdit(el.dataset.id);
acts['t-close'] = el => openTradeEdit(el.dataset.id, { closing: true });
acts['t-del'] = async el => {
  const t = D.byId(el.dataset.id); if (!t) return;
  if (await confirmSheet({ title: 'Apagar este trade?', text: `${t.asset} em ${fmtDateFull(t.date)}. Você terá alguns segundos para desfazer.`, ok: 'Apagar', danger: true })) {
    const copy = JSON.parse(JSON.stringify(t));
    D.remove(t._id);
    // Só limpa as fotos órfãs depois que a janela de Desfazer fecha.
    setTimeout(() => { if (!D.byId(copy._id)) P.gc(D.usedPhotoIds()); }, 6500);
    toast('Trade apagado', 6000, { label: 'Desfazer', fn: () => { D.restore(copy); toast('Trade restaurado ✓'); } });
  }
};
acts['t-getlink'] = async el => {
  const t = D.byId(el.dataset.id); if (!t) return;
  el.disabled = true; el.textContent = 'Baixando…';
  try {
    const ref = await P.importTV(t.link);
    D.update(t._id, { photos: [...(t.photos || []), { ...ref, label: 'Entrada' }] });
    P.pending.delete(ref.id); toast('Foto salva ✓');
  } catch (e) { el.disabled = false; el.textContent = 'Baixar o print do link'; toast(String(e.message || e).slice(0, 90)); }
};

// ---------- edição, fechamento e novo ----------
export function openTradeEdit(id, { closing = false } = {}) {
  const t = D.byId(id); if (!t) return;
  if (closing && !A.isOpen(t)) closing = false;
  const base = closing ? closingState(t) : t;
  let form = null;
  const pg = openPage({
    title: closing ? 'Fechar trade' : 'Editar trade', cls: 'formpage',
    onClose: () => form && form.dispose(),
    beforeClose: async () => !form || !form.isDirty() || confirmSheet({
      title: 'Descartar alterações?', text: 'As mudanças deste trade ainda não foram salvas.', ok: 'Descartar', danger: true,
    }),
  });
  pg.body.innerHTML = `<div class="form-wrap">${closing ? `<div class="open-note" style="margin-bottom:14px"><i>${icon('check', 19)}</i><div><b>Fechando ${esc(t.asset)}</b><p class="hint">Aberto em ${fmtDMY(t.openDate || t.date)}. Escolha o resultado e confira o R.</p></div></div>` : ''}${formHTML(base, { closing })}</div><div class="sticky-save"><button type="button" class="btn" id="f-save">${closing ? 'Salvar fechamento' : 'Salvar alterações'}</button></div>`;
  form = bindForm(pg.body, base, { closing });
  pg.body.querySelector('#f-save').onclick = () => {
    const p = form.read(); if (!p) return;
    D.update(id, p); form.markSaved(); pg.close(); toast(closing ? `Trade fechado em ${fmtR(p.r)} ✓` : 'Atualizado ✓', 2600);
  };
}

export function renderNovo(go) {
  const draft = D.tradeDraft();
  $('#view').innerHTML = `<header class="top"><div><h1>Novo trade</h1><p class="sub">Rápido no essencial; o resto é opcional</p></div><span class="autosave-lbl" id="f-auto">Rascunho automático</span></header>
    ${draft ? `<div class="draft-bar"><i>${icon('undo', 19)}</i><div><b>Rascunho recuperado</b><small>${draft.savedAt ? `salvo às ${fmtTime(draft.savedAt)}` : 'continuar de onde parou'}</small></div><button type="button" class="link" id="draft-discard">Descartar</button></div>` : ''}
    <div class="form-wrap">${formHTML(draft || {})}</div><div class="sticky-save inline"><button type="button" class="btn" id="f-save">Salvar trade</button></div>`;
  const form = bindForm($('#view'), draft || {}, { draftMode: true, restoredDraft: !!draft });
  let disposeOpts = { discardPhotos: true };
  setNovoGuard({
    async check() {
      if (!form.isDirty()) { D.clearDraft(); disposeOpts = { discardPhotos: true }; return true; }
      return new Promise(res => {
        let answered = false;
        const body = openSheet(`<h2>Sair sem salvar o trade?</h2><p class="hint" style="margin:-6px 0 16px">Você pode guardar o rascunho e continuar depois na aba Novo.</p>
          <div class="stack-btns">
            <button type="button" class="btn" data-x="keep">Manter rascunho e sair</button>
            <button type="button" class="btn danger" data-x="drop">Descartar rascunho</button>
            <button type="button" class="btn ghost" data-x="stay">Continuar editando</button>
          </div>`, { onClose: () => { if (!answered) res(false); } });
        body.querySelectorAll('[data-x]').forEach(b => b.onclick = () => {
          answered = true; const x = b.dataset.x;
          if (x === 'keep') { form.flushDraft(); disposeOpts = { discardPhotos: false }; }
          if (x === 'drop') { D.clearDraft(); disposeOpts = { discardPhotos: true }; }
          body.close(); res(x !== 'stay');
        });
      });
    },
    cleanup() { form.dispose(disposeOpts); },
  });
  const discardBtn = $('#draft-discard');
  if (discardBtn) discardBtn.onclick = async () => {
    if (!(await confirmSheet({ title: 'Descartar este rascunho?', text: 'Os campos e as fotos adicionadas ao rascunho serão removidos.', ok: 'Descartar', danger: true }))) return;
    D.clearDraft(); setNovoGuard(null); form.dispose({ discardPhotos: true }); renderNovo(go); toast('Rascunho descartado');
  };
  const saveBtn = $('#f-save');
  saveBtn.onclick = () => {
    const p = form.read(); if (!p) return;
    saveBtn.disabled = true;
    D.add(p); form.markSaved();
    toast(p.result === 'OPEN' ? 'Trade em aberto salvo ✓' : 'Trade salvo ✓');
    go('painel', { force: true });
  };
}
