// Cálculos de estatística. Tudo em R, a partir da lista de trades recebida.
import { sum, MON, daysBetween, todayISO, addDays, dow, clamp } from './util.js';

export const isOpen = t => t.result === 'OPEN';
export const isWin = t => t.result === 'WIN';
export const isLoss = t => t.result === 'LOSS';
export const isBE = t => t.result === 'BE';
const R = t => +t.r || 0;
const closedOnly = list => list.filter(t => !isOpen(t));

/** Mantém o sinal de R coerente com o resultado escolhido. Vazio continua null (exceto empate/aberto = 0). */
export function normalizeResultR(result, r) {
  if (result === 'OPEN' || result === 'BE') return 0;
  const n = r === '' || r === null || r === undefined || isNaN(+r) ? null : +r;
  if (n === null) return null;
  if (result === 'WIN') return Math.abs(n);
  if (result === 'LOSS') return -Math.abs(n);
  return n;
}
export const resultFromR = r => (+r > 0 ? 'WIN' : +r < 0 ? 'LOSS' : 'BE');

export function stats(list) {
  const settled = closedOnly(list);
  const n = list.length;
  const wins = settled.filter(isWin), losses = settled.filter(isLoss);
  const be = settled.filter(isBE).length;
  const open = n - settled.length;
  const closed = wins.length + losses.length;
  const sumR = sum(settled, R);
  const gw = sum(wins, R), gl = -sum(losses, R);
  let cum = 0, peak = 0, maxDD = 0;
  const curve = settled.map(t => { cum += R(t); peak = Math.max(peak, cum); maxDD = Math.max(maxDD, peak - cum); return { date: t.date, cum, dd: peak - cum }; });
  let bestW = 0, bestL = 0, run = 0, last = null;
  for (const t of settled) {
    if (!isWin(t) && !isLoss(t)) continue;
    run = t.result === last ? run + 1 : 1; last = t.result;
    if (isWin(t)) bestW = Math.max(bestW, run); else bestL = Math.max(bestL, run);
  }
  const curStreak = last ? run * (last === 'WIN' ? 1 : -1) : 0;
  const winrate = closed ? wins.length / closed * 100 : 0;
  const avgW = wins.length ? gw / wins.length : 0;
  const avgL = losses.length ? gl / losses.length : 0;
  const pf = gl > 0 ? gw / gl : (gw > 0 ? Infinity : 0);
  const exp = closed ? (gw - gl) / closed : 0;
  return { n, settled: settled.length, open, wins: wins.length, losses: losses.length, be, closed, sumR, winrate, avgW, avgL, pf, exp, maxDD, curve, curStreak, bestW, bestL, gw, gl };
}

export function groupBy(list, keyFn) {
  const m = new Map();
  for (const t of list) { const k = keyFn(t) || '—'; (m.get(k) || m.set(k, []).get(k)).push(t); }
  return [...m.entries()].map(([k, v]) => ({ key: k, ...stats(v) }));
}

/** Grade ano × mês com a soma de R de cada mês (trades abertos não entram no resultado). */
export function monthlyGrid(list) {
  const cells = {}, cnt = {}, tot = {};
  for (const t of closedOnly(list)) {
    const y = t.date.slice(0, 4), m = +t.date.slice(5, 7) - 1, k = `${y}-${m}`;
    cells[k] = (cells[k] || 0) + R(t); cnt[k] = (cnt[k] || 0) + 1; tot[y] = (tot[y] || 0) + R(t);
  }
  return { years: Object.keys(tot).sort().reverse(), cells, cnt, tot };
}

/** Expectativa e winrate nas últimas n operações fechadas, a cada trade. */
export function rolling(list, n = 20) {
  const ts = closedOnly(list), out = [];
  for (let i = n - 1; i < ts.length; i++) {
    const w = ts.slice(i - n + 1, i + 1);
    const wins = w.filter(isWin).length, losses = w.filter(isLoss).length;
    out.push({ date: ts[i].date, exp: sum(w, R) / n, wr: wins + losses ? wins / (wins + losses) * 100 : 0 });
  }
  return out;
}

/** R acumulado por grupo, mês a mês (os `top` grupos com mais trades fechados). */
export function cumByGroup(list, keyFn, top = 5) {
  const ts = closedOnly(list);
  if (!ts.length) return { keys: [], labels: [], series: [] };
  const groups = new Map();
  for (const t of ts) { const k = keyFn(t) || '—'; (groups.get(k) || groups.set(k, []).get(k)).push(t); }
  const ranked = [...groups.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, top);
  const first = ts[0].date, last = ts[ts.length - 1].date;
  let y = +first.slice(0, 4), m = +first.slice(5, 7) - 1;
  const ly = +last.slice(0, 4), lm = +last.slice(5, 7) - 1;
  const keys = [];
  while (y < ly || (y === ly && m <= lm)) { keys.push(`${y}-${String(m + 1).padStart(2, '0')}`); m++; if (m > 11) { m = 0; y++; } }
  const labels = keys.map(k => MON[+k.slice(5) - 1] + (keys.length > 12 ? '/' + k.slice(2, 4) : ''));
  const series = ranked.map(([key, gts]) => {
    const byM = {}; gts.forEach(t => { const k = t.date.slice(0, 7); byM[k] = (byM[k] || 0) + R(t); });
    let c = 0; const data = keys.map(k => { c += (byM[k] || 0); return +c.toFixed(2); });
    return { key, n: gts.length, total: c, data };
  });
  return { keys, labels, series };
}

/** Quantas vezes cada tamanho de sequência de perdas / ganhos aconteceu. */
export function streakDist(list) {
  const loss = {}, win = {};
  let run = 0, last = null;
  const flush = () => { if (last === 'LOSS') loss[run] = (loss[run] || 0) + 1; else if (last === 'WIN') win[run] = (win[run] || 0) + 1; };
  for (const t of list) {
    if (!isWin(t) && !isLoss(t)) continue;
    if (t.result === last) run++; else { flush(); run = 1; last = t.result; }
  }
  flush();
  return { loss, win };
}
/** Média de trades até aparecer uma sequência de k perdas seguidas, com chance q de perder cada trade. */
export const expectedWait = (q, k) => (q > 0 && q < 1 ? (1 - Math.pow(q, k)) / ((1 - q) * Math.pow(q, k)) : Infinity);

/** Compara trades com e sem cada marca (confluência). Só entram os trades com ao menos uma marca. */
export function flagStats(list, field, names) {
  const analyzed = closedOnly(list).filter(t => Array.isArray(t[field]) && t[field].length);
  const base = stats(analyzed);
  const rows = names.map(name => {
    const withIt = analyzed.filter(t => t[field].includes(name));
    const without = analyzed.filter(t => !t[field].includes(name));
    return { name, w: stats(withIt), wo: stats(without), n: withIt.length };
  }).filter(x => x.n > 0);
  return { analyzed: analyzed.length, base, rows };
}

/** Resultado por número de confluências marcadas. */
export function byConfCount(list) {
  const analyzed = closedOnly(list).filter(t => Array.isArray(t.conf) && t.conf.length);
  return groupBy(analyzed, t => String(t.conf.length)).sort((a, b) => +a.key - +b.key);
}

export function durations(list, today = todayISO()) {
  const ok = list.filter(t => t.openDate).map(t => {
    const end = isOpen(t) ? today : t.date;
    return end >= t.openDate ? { ...t, days: daysBetween(t.openDate, end) } : null;
  }).filter(Boolean);
  const avg = a => (a.length ? sum(a, t => t.days) / a.length : 0);
  const w = ok.filter(isWin), l = ok.filter(isLoss), o = ok.filter(isOpen);
  return { n: ok.length, avg: avg(ok), avgW: avg(w), avgL: avg(l), nW: w.length, nL: l.length, nOpen: o.length, avgOpen: avg(o) };
}

/** Resumo da semana (segunda a domingo) e do dia, com limites pessoais de perda em R. */
export function weekSummary(list, today = todayISO(), limits = {}) {
  const monday = addDays(today, -((dow(today) + 6) % 7)), sunday = addDays(monday, 6);
  const settled = closedOnly(list);
  const wk = settled.filter(t => t.date >= monday && t.date <= sunday);
  const dy = settled.filter(t => t.date === today);
  const weekR = sum(wk, R), todayR = sum(dy, R);
  const dayLim = +limits.day || 0, weekLim = +limits.week || 0;
  return {
    monday, sunday, n: wk.length, weekR, todayN: dy.length, todayR,
    dayLim, weekLim,
    dayLeft: dayLim ? Math.max(0, dayLim + Math.min(0, todayR)) : null,
    weekLeft: weekLim ? Math.max(0, weekLim + Math.min(0, weekR)) : null,
    dayUsed: dayLim ? clamp(-todayR / dayLim, 0, 1) : 0,
    weekUsed: weekLim ? clamp(-weekR / weekLim, 0, 1) : 0,
    dayHit: dayLim > 0 && todayR <= -dayLim + 1e-9,
    weekHit: weekLim > 0 && weekR <= -weekLim + 1e-9,
  };
}

/** R máximo a favor: quanto os vencedores deixaram na mesa e quantos perdedores já estiveram no lucro. */
export function mfeStats(list) {
  const ok = closedOnly(list).filter(t => t.mfe !== undefined && t.mfe !== null && t.mfe !== '' && !isNaN(+t.mfe));
  const w = ok.filter(isWin), l = ok.filter(isLoss);
  return {
    n: ok.length,
    left: w.length ? sum(w, t => Math.max(0, +t.mfe - R(t))) / w.length : 0, nW: w.length,
    loserAvg: l.length ? sum(l, t => +t.mfe) / l.length : 0, nL: l.length,
    loserWent1: l.filter(t => +t.mfe >= 1).length,
  };
}

// ---------- R a partir dos preços ----------
const num = v => (v === '' || v === null || v === undefined || isNaN(+v) ? null : +v);
const sideOf = (dir, entry, stop) => (dir === 'BUY' || dir === 'SELL' ? dir : (entry !== null && stop !== null && entry !== stop ? (stop < entry ? 'BUY' : 'SELL') : null));
export const inferDir = (dir, entry, stop) => sideOf(dir, num(entry), num(stop)) || '';
export function calcR({ dir, entry, stop, exit }) {
  entry = num(entry); stop = num(stop); exit = num(exit);
  if (entry === null || stop === null || exit === null || entry === stop) return null;
  const side = sideOf(dir, entry, stop); if (!side) return null;
  const risk = side === 'BUY' ? entry - stop : stop - entry;
  if (risk <= 0) return null;
  return (side === 'BUY' ? exit - entry : entry - exit) / risk;
}
export function plannedRR({ dir, entry, stop, target }) {
  return calcR({ dir: inferDir(dir, entry, stop), entry, stop, exit: target });
}

/** Compara o risco/retorno planejado (entrada, stop e alvo) com o R realmente saído. */
export function planStats(list) {
  const rows = closedOnly(list).map(t => ({ t, plan: plannedRR(t) })).filter(x => x.plan !== null && x.plan > 0);
  const hasMfe = t => t.mfe !== undefined && t.mfe !== null && t.mfe !== '' && !isNaN(+t.mfe);
  const withMfe = rows.filter(x => hasMfe(x.t) && +x.t.mfe >= 0);
  const hit = withMfe.filter(x => +x.t.mfe >= x.plan - 1e-9);
  const wins = rows.filter(x => isWin(x.t));
  const early = wins.filter(x => R(x.t) < x.plan * .8 - 1e-9);
  const avg = (a, f) => (a.length ? sum(a, f) / a.length : 0);
  return {
    n: rows.length,
    avgPlan: avg(rows, x => x.plan), avgReal: avg(rows, x => R(x.t)),
    winPlan: avg(wins, x => x.plan), winReal: avg(wins, x => R(x.t)),
    mfeN: withMfe.length, hit: hit.length, hitRate: withMfe.length ? hit.length / withMfe.length * 100 : null,
    wins: wins.length, earlyWins: early.length,
  };
}

/** Aderência ao risco sugerido pelo setup, quando o usuário informa `riskPct` no trade (±10% de tolerância). */
export function riskAdherence(list, suggestedOf) {
  const rows = closedOnly(list).filter(t => +t.riskPct > 0).map(t => ({ t, sug: +suggestedOf(t) || 0 })).filter(x => x.sug > 0);
  const ok = rows.filter(x => +x.t.riskPct <= x.sug * 1.1 + 1e-9);
  const over = rows.filter(x => +x.t.riskPct > x.sug * 1.1 + 1e-9);
  return { n: rows.length, ok: ok.length, over: over.length, okStats: stats(ok.map(x => x.t)), overStats: stats(over.map(x => x.t)) };
}
