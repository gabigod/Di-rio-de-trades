// Aba Painel: resultado, trades em aberto, calendário, proteção de risco, leitura rápida, fotos e últimos trades.
import * as D from '../data.js';
import * as A from '../analytics.js';
import * as P from '../photos.js';
import { $, esc, fmtR, fmtDate, fmtDM, rCls, pct, num, MONF, WD, sum, todayISO, C, alpha, clamp } from '../util.js';
import { icon } from '../icons.js';
import { acts, openSheet } from '../ui.js';
import { S, yearChips, filtered, clearTradeFilters } from '../state.js';
import { setSetting } from '../store.js';
import { mount, lineDs, wash, tip, meter } from '../charts.js';
import { tradeRow } from './trades.js';

const short = r => fmtR(r, 1).replace(/R$/, '');
const resCls = t => (t.result === 'OPEN' ? 'o' : t.result === 'WIN' ? 'w' : t.result === 'LOSS' ? 'l' : 'b');
const dirName = d => (d === 'BUY' ? 'Compra' : d === 'SELL' ? 'Venda' : '');

let calYM = null, calYearSel = null;
function calMonth(list) {
  const now = new Date(), cur = [now.getFullYear(), now.getMonth()];
  if (!calYM || calYearSel !== S.year) {
    if (S.year !== 'Todos') {
      const last = [...list].pop();
      calYM = last ? [+last.date.slice(0, 4), +last.date.slice(5, 7) - 1] : [+S.year, 0];
    } else {
      const hasCurYear = list.some(t => t.date.startsWith(String(cur[0])));
      const last = [...list].pop();
      calYM = hasCurYear || !last ? cur : [+last.date.slice(0, 4), +last.date.slice(5, 7) - 1];
    }
    calYearSel = S.year;
  }
  return calYM;
}

export function renderPainel() {
  const list = filtered(), settled = list.filter(t => !A.isOpen(t)), s = A.stats(list);
  const period = S.year === 'Todos' ? 'todo o histórico' : S.year;
  $('#view').innerHTML = `
    <header class="top">
      <div><h1>Diário</h1><p class="sub">${list.length} trades${s.open ? ` · ${s.open} em aberto` : ''}<i class="sep"></i>${period}</p></div>
      <button type="button" class="icon-btn" data-act="settings" aria-label="Ajustes">${icon('gear')}</button>
    </header>
    ${yearChips()}
    ${list.length ? (settled.length ? hero(s) + tiles(s) : '') : emptyAll()}
    ${openTradesCard(list)}
    ${list.length ? weekGuardCard() : ''}
    ${settled.length ? `<section class="card cal-card" id="cal-card"></section>` : ''}
    ${photoStrip(list)}
    ${settled.length ? insightCard(list, s) : ''}
    ${list.length ? `<section class="card"><div class="sec-head"><h3>Últimos trades</h3><button type="button" class="link" data-act="go" data-v="trades">Ver todos</button></div>
      <div class="list flat">${[...list].slice(-5).reverse().map(tradeRow).join('')}</div></section>` : ''}`;
  if (settled.length) { drawHero(s); drawCal(settled); }
  P.hydrate($('#view'));
}

function emptyAll() {
  return `<section class="card empty-hero">${icon('trend', 34)}<h3>Comece seu diário</h3><p class="hint">Registre um trade fechado ou deixe uma posição em andamento. A curva de R, o calendário e as estatísticas aparecem aqui.</p>
    <button type="button" class="btn" data-act="go" data-v="novo">Registrar primeiro trade</button>
    <button type="button" class="link center" data-act="bk-load">Restaurar um backup</button></section>`;
}

// ---------- resultado ----------
function hero(s) {
  const hasCurve = s.curve.length >= 2;
  return `<section class="card hero"${hasCurve ? '' : ' style="padding-bottom:18px"'}>
    <div class="hero-top">
      <div><div class="lbl">Resultado acumulado</div><div class="big num ${rCls(s.sumR)}">${fmtR(s.sumR, 1)}</div></div>
      <div class="hero-pills"><span class="pill">${pct(s.winrate, 0)} de acerto</span><span class="pill">${s.wins}W · ${s.losses}L${s.be ? ` · ${s.be}BE` : ''}</span>${s.open ? `<span class="pill open">${s.open} em aberto</span>` : ''}</div>
    </div>
    ${hasCurve ? '<div class="cv" style="height:118px"><canvas id="c-hero" aria-label="Curva de resultado acumulado em R"></canvas></div>' : '<p class="hint" style="margin-top:10px">Mais um trade fechado desenha a curva de resultado.</p>'}
  </section>`;
}
function drawHero(s) {
  if (s.curve.length < 2) return;
  const data = s.curve.map(c => +c.cum.toFixed(2)), up = data[data.length - 1] >= 0, col = up ? C.up : C.dn;
  mount('c-hero', {
    type: 'line',
    data: { labels: s.curve.map(c => fmtDate(c.date)), datasets: [lineDs(data, col, { fill: true, backgroundColor: wash(col) })] },
    options: {
      layout: { padding: { right: 44, top: 10, bottom: 2 } }, interaction: { intersect: false, mode: 'index' },
      plugins: { legend: { display: false }, crosshair: true, endMarks: { dot: true, fmt: v => fmtR(v, 1) }, tooltip: { ...tip(v => fmtR(v, 1)), displayColors: false } },
      scales: { x: { display: false }, y: { display: false, grace: '8%' } },
    },
  });
}
function tiles(s) {
  const t = (k, v, cls = '', sub = '') => `<div class="tile"><div class="k">${k}</div><div class="v num ${cls}">${v}</div>${sub ? `<div class="s num">${sub}</div>` : ''}</div>`;
  const streak = s.curStreak ? `${Math.abs(s.curStreak)}${s.curStreak > 0 ? 'W' : 'L'}` : '—';
  return `<div class="tiles">
    ${t('Fator de lucro', s.pf === Infinity ? '∞' : num(s.pf, 2), s.pf >= 1 ? 'pos' : 'neg')}
    ${t('Expectativa', fmtR(s.exp), rCls(s.exp), 'por trade')}
    ${t('Perda máxima', s.maxDD ? '−' + num(s.maxDD, 1) + 'R' : '0R', s.maxDD ? 'neg' : 'mut', 'queda do pico')}
    ${t('Ganho médio', s.avgW ? '+' + num(s.avgW, 2) + 'R' : '—', s.avgW ? 'pos' : 'mut')}
    ${t('Perda média', s.avgL ? '−' + num(s.avgL, 2) + 'R' : '—', s.avgL ? 'neg' : 'mut')}
    ${t('Sequência', streak, rCls(s.curStreak), `máx ${s.bestW}W · ${s.bestL}L`)}
  </div>`;
}

// ---------- trades em aberto ----------
function openTradesCard(list) {
  const open = list.filter(A.isOpen).reverse();
  if (!open.length) return '';
  const rows = open.slice(0, 4).map(t => {
    const days = Math.max(0, (Date.parse(todayISO()) - Date.parse(t.openDate || t.date)) / 864e5);
    const rr = A.plannedRR(t), lv = D.levelOf(t);
    return `<div class="op-row" role="button" tabindex="0" data-act="trade" data-id="${esc(t._id)}">
      <div class="mid"><div class="a">${esc(t.asset)}${t.dir ? `<span class="dir">${dirName(t.dir)}</span>` : ''}${lv ? `<span class="lvb l${lv}">${D.LEVEL_NAME[lv]}</span>` : ''}</div>
        <div class="b2">há ${days} ${days === 1 ? 'dia' : 'dias'}${t.strategy ? `<i class="sep"></i>${esc(t.strategy)}` : ''}</div></div>
      <div class="op-side">${rr !== null && rr > 0 ? `<span class="num mut">1:${String(Math.round(rr * 10) / 10).replace('.', ',')}</span>` : ''}<button type="button" class="btn ghost sm" data-act="t-close" data-id="${esc(t._id)}">Fechar</button></div>
    </div>`;
  }).join('');
  return `<section class="card open-card"><div class="sec-head"><h3><i class="pulse-dot"></i>Em andamento <span class="cnt-pill">${open.length}</span></h3>
      <button type="button" class="link" data-act="p-open">Ver todos</button></div>${rows}
    ${open.length > 4 ? `<button type="button" class="link center" data-act="p-open">+ ${open.length - 4} em aberto</button>` : ''}</section>`;
}
acts['p-open'] = () => { clearTradeFilters(); S.F.res = 'OPEN'; acts.go({ dataset: { v: 'trades' } }); };

// ---------- proteção de perda diária / semanal ----------
function weekGuardCard() {
  const w = A.weekSummary(D.trades, todayISO(), D.riskLimits());
  const hasLim = w.dayLim > 0 || w.weekLim > 0;
  const hit = w.dayHit || w.weekHit;
  const near = !hit && ((w.dayLim && w.dayUsed >= .7) || (w.weekLim && w.weekUsed >= .7));
  const bar = (label, r, lim, left, used, isHit) => {
    if (!lim) return '';
    const col = isHit ? C.dn : used >= .7 ? C.warn : C.acc;
    const txt = isHit ? `limite de −${num(lim, 1)}R atingido` : r < 0 ? `restam ${num(left, 1)}R até −${num(lim, 1)}R` : `folga de ${num(lim, 1)}R negativos`;
    return `<div class="guard-row"><div><span>${label}</span><b class="${isHit ? 'neg' : used >= .7 ? 'warn' : ''}">${txt}</b></div>${meter(used, col, 5)}</div>`;
  };
  return `<section class="card guard-card${hit ? ' hit' : near ? ' near' : ''}">
    <div class="sec-head"><h3>${icon('shield', 17)} Proteção de risco</h3><button type="button" class="link" data-act="risk-limits">${hasLim ? 'Limites' : 'Definir limites'}</button></div>
    <div class="kv2 guard-kv">
      <div><span>Semana · ${fmtDM(w.monday)}–${fmtDM(w.sunday)}</span><b class="num ${rCls(w.weekR)}">${fmtR(w.weekR, 1)}</b><small>${w.n} ${w.n === 1 ? 'trade fechado' : 'trades fechados'}</small></div>
      <div><span>Hoje</span><b class="num ${rCls(w.todayR)}">${fmtR(w.todayR, 1)}</b><small>${w.todayN} ${w.todayN === 1 ? 'trade fechado' : 'trades fechados'}</small></div>
    </div>
    ${hasLim ? `${bar('Perda na semana', w.weekR, w.weekLim, w.weekLeft, w.weekUsed, w.weekHit)}${bar('Perda hoje', w.todayR, w.dayLim, w.dayLeft, w.dayUsed, w.dayHit)}`
      : `<button type="button" class="guard-cta" data-act="risk-limits">Defina quantos R negativos param o seu dia ou a sua semana ${icon('chev', 16)}</button>`}
    ${hit ? `<p class="guard-msg neg">${icon('alert', 16)} Limite atingido. Pare de operar e revise antes de arriscar mais.</p>` : near ? `<p class="guard-msg warn">Perto do limite: considere encerrar por hoje ou reduzir o risco.</p>` : ''}
  </section>`;
}

// ---------- calendário ----------
function drawCal(list) {
  const [Y, M] = calMonth(list);
  const byDay = new Map();
  list.forEach(t => { byDay.set(t.date, (byDay.get(t.date) || 0) + (+t.r || 0)); });
  const first = new Date(Date.UTC(Y, M, 1)).getUTCDay(), days = new Date(Date.UTC(Y, M + 1, 0)).getUTCDate();
  const cells = Array(first).fill(null);
  for (let d = 1; d <= days; d++) cells.push(`${Y}-${String(M + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  while (cells.length % 7) cells.push(null);
  const today = todayISO(), now = new Date(), isCur = Y === now.getFullYear() && M === now.getMonth();
  let monthR = 0, monthDays = 0, html = '';
  for (let i = 0; i < cells.length; i += 7) {
    const row = cells.slice(i, i + 7); let wk = 0, wkHas = false;
    html += row.map(key => {
      if (!key) return '<div class="cd off"></div>';
      const r = byDay.get(key), d = +key.slice(8);
      if (r === undefined) return `<div class="cd${key === today ? ' today' : ''}"><i>${d}</i></div>`;
      wk += r; wkHas = true; monthR += r; monthDays++;
      const a = clamp(.16 + Math.abs(r) / 4 * .42, .16, .58);
      const bg = r > 0 ? alpha(C.up, a) : r < 0 ? alpha(C.dn, a) : 'rgba(142,142,153,.22)';
      return `<button type="button" class="cd has${key === today ? ' today' : ''}" style="background:${bg}" data-act="day" data-day="${key}" aria-label="${d} de ${MONF[M]}: ${fmtR(r, 1)}"><i>${d}</i><b class="num">${short(r)}</b></button>`;
    }).join('') + `<div class="cw num ${wkHas ? rCls(wk) : 'mut'}">${wkHas ? short(wk) : ''}</div>`;
  }
  $('#cal-card').innerHTML = `
    <div class="cal-head"><button type="button" class="icon-btn sm" data-act="cal" data-d="-1" aria-label="Mês anterior">${icon('back', 18)}</button>
      <div class="cal-title"><b>${MONF[M]} ${Y}</b><span class="num ${rCls(monthR)}">${monthDays ? `${fmtR(monthR, 1)}<i class="sep"></i>${monthDays} ${monthDays === 1 ? 'dia' : 'dias'}` : 'sem trades fechados'}</span></div>
      ${!isCur ? `<button type="button" class="cal-today" data-act="cal-today">Hoje</button>` : ''}
      <button type="button" class="icon-btn sm" data-act="cal" data-d="1" aria-label="Próximo mês">${icon('chev', 18)}</button></div>
    <div class="cal"><div class="cal-dow">${WD.map(w => `<span>${w}</span>`).join('')}<span>Sem</span></div>${html}</div>`;
}
acts.cal = el => {
  const list = filtered().filter(t => !A.isOpen(t)); let [Y, M] = calMonth(list); M += +el.dataset.d;
  if (M < 0) { M = 11; Y--; } else if (M > 11) { M = 0; Y++; }
  calYM = [Y, M]; drawCal(list);
};
acts['cal-today'] = () => { const n = new Date(); calYM = [n.getFullYear(), n.getMonth()]; drawCal(filtered().filter(t => !A.isOpen(t))); };
acts.day = el => {
  const day = el.dataset.day, ts = filtered().filter(t => t.date === day && !A.isOpen(t));
  const r = sum(ts, t => +t.r || 0);
  const body = openSheet(`<div class="sheet-head"><h2>${fmtDate(day)}</h2><span class="num big-s ${rCls(r)}">${fmtR(r)}</span></div>
    <div class="list flat">${[...ts].reverse().map(tradeRow).join('')}</div>`, { label: `Trades de ${fmtDate(day)}` });
  P.hydrate(body);
};

// ---------- últimas fotos ----------
function photoStrip(list) {
  const ts = [...list].reverse().filter(t => (t.photos || []).length).slice(0, 10);
  if (ts.length < 2) return '';
  return `<section class="card strip-card"><div class="sec-head"><h3>Últimas fotos</h3><button type="button" class="link" data-act="go-gallery">Galeria</button></div>
    <div class="strip">${ts.map(t => `<button type="button" class="sp" data-act="trade" data-id="${esc(t._id)}" aria-label="${esc(t.asset)} ${fmtDate(t.date)}">${P.imgTag(t.photos[0], { thumb: true, alt: `${t.asset} ${fmtDate(t.date)}` })}
      <span class="sp-r num ${resCls(t)}">${A.isOpen(t) ? 'Aberto' : short(+t.r || 0)}</span><span class="sp-a">${esc(t.asset)}</span></button>`).join('')}</div></section>`;
}
acts['go-gallery'] = () => { S.mode = 'gallery'; acts.go({ dataset: { v: 'trades' } }); };

// ---------- leitura rápida (substitui o antigo cartão de contas) ----------
function insightCard(list, s) {
  const items = [];
  const lv = [3, 2, 1].map(n => ({ n, st: A.stats(list.filter(t => D.levelOf(t) === n)) })).filter(x => x.st.closed >= 5);
  if (lv.length >= 2) {
    const best = [...lv].sort((a, b) => b.st.exp - a.st.exp)[0], worst = [...lv].sort((a, b) => a.st.exp - b.st.exp)[0];
    if (best.n !== worst.n) items.push({
      i: 'layers', cls: best.st.exp > 0 ? 'up' : '',
      title: `${D.setupName(best.n)} lidera com ${fmtR(best.st.exp)} por trade`,
      sub: `${D.setupName(worst.n)} faz ${fmtR(worst.st.exp)} por trade · toque para comparar`,
      act: 'p-setups',
    });
  }
  if (s.curStreak <= -2) items.push({ i: 'alert', cls: 'dn', title: `${Math.abs(s.curStreak)} perdas seguidas no período`, sub: 'Evite tentar recuperar no próximo trade. Respeite o risco do setup.', act: 'p-disc' });
  else if (s.curStreak >= 3) items.push({ i: 'bolt', cls: 'up', title: `${s.curStreak} ganhos seguidos`, sub: 'Boa fase não é sinal para aumentar a mão fora do plano.', act: 'p-disc' });

  const unreviewed = list.filter(t => !A.isOpen(t) && !Array.isArray(t.tags)).length;
  if (unreviewed >= 5 && items.length < 2) items.push({
    i: 'flag', cls: '', title: `${unreviewed} trades ainda sem revisão de erros`,
    sub: 'Marcar “sem erro” ou o desvio libera o custo dos erros em Stats.', act: 'p-review',
  });
  if (!items.length) {
    const bestStrat = A.groupBy(list.filter(t => !A.isOpen(t) && t.strategy), t => t.strategy).filter(g => g.closed >= 5).sort((a, b) => b.exp - a.exp)[0];
    if (bestStrat) items.push({ i: 'trend', cls: bestStrat.exp >= 0 ? 'up' : 'dn', title: `${bestStrat.key}: ${fmtR(bestStrat.exp)} por trade`, sub: `${bestStrat.closed} trades · ${pct(bestStrat.winrate, 0)} de acerto`, act: 'p-setups' });
  }
  if (!items.length) return '';
  return `<section class="card insights"><div class="sec-head"><h3>Leitura rápida</h3><button type="button" class="link" data-act="go" data-v="stats">Stats</button></div>
    ${items.slice(0, 2).map(x => `<button type="button" class="ins-row" data-act="${x.act}"><i class="lic ${x.cls}">${icon(x.i, 18)}</i><div><b>${esc(x.title)}</b><small>${esc(x.sub)}</small></div>${icon('chev', 16)}</button>`).join('')}</section>`;
}
acts['p-setups'] = () => { S.statsTab = 'setups'; setSetting('statsTab', 'setups'); acts.go({ dataset: { v: 'stats' } }); };
acts['p-disc'] = () => { S.statsTab = 'disc'; setSetting('statsTab', 'disc'); acts.go({ dataset: { v: 'stats' } }); };
acts['p-review'] = () => { clearTradeFilters(); acts.go({ dataset: { v: 'trades' } }); };
