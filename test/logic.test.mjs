// Testes dos cálculos e da migração de dados (node). Simula localStorage porque os módulos o usam ao carregar.
import assert from 'node:assert/strict';
const mem = {};
globalThis.localStorage = {
  getItem: k => (k in mem ? mem[k] : null),
  setItem: (k, v) => { mem[k] = String(v); },
  removeItem: k => { delete mem[k]; },
};
globalThis.window = { dispatchEvent() {}, addEventListener() {}, removeEventListener() {} };
globalThis.CustomEvent = class { constructor(t) { this.type = t; } };

const U = await import('../src/util.js');
const A = await import('../src/analytics.js');
const D = await import('../src/data.js');
const { setSetting } = await import('../src/store.js');
const { tradesToCSV } = await import('../src/export.js');
const B = await import('../src/backup.js');

let ok = 0, total = 0;
const t = (name, fn) => { total++; try { fn(); ok++; console.log('ok  ', name); } catch (e) { console.error('FALHA', name, '\n', e); process.exitCode = 1; } };
const original = JSON.parse(JSON.stringify(D.trades));

// ---- formatação, parsing e datas
t('fmtR e pct', () => {
  assert.equal(U.fmtR(2), '+2R'); assert.equal(U.fmtR(-1.5), '−1,5R');
  assert.equal(U.fmtR(0), '0R'); assert.equal(U.fmtR(0.004), '0R');
  assert.equal(U.pct(43.12, 1), '43,1%');
});
t('parseNum aceita vírgula e ponto', () => {
  assert.equal(U.parseNum('1,08500'), 1.085); assert.equal(U.parseNum(' -0,5 '), -0.5);
  assert.equal(U.parseNum(''), null); assert.equal(U.parseNum('abc'), null);
});
t('datas e validação ISO', () => {
  assert.equal(U.fmtDate('2026-11-05'), '05/11/26'); assert.equal(U.fmtDateFull('2026-11-05'), '05/11/2026');
  assert.equal(U.daysBetween('2026-11-01', '2026-11-20'), 19); assert.equal(U.addDays('2026-11-28', 5), '2026-12-03');
  assert.equal(U.validISO('2026-02-28'), true); assert.equal(U.validISO('2026-02-30'), false); assert.equal(U.validISO('05/11/2026'), false);
});

// ---- dados do histórico
t('seed carregado com fotos e sem contas', () => {
  assert.equal(D.trades.length, 139);
  assert.equal(D.trades.filter(x => x.photos.length).length, 132);
  assert.equal(D.trades[0].photos[0].id.startsWith('tv:'), true);
  assert.equal(D.trades.filter(x => x.photos[0] && x.photos[0].id === 'tv:DjbMEzCJ').length, 2);
  assert.ok(D.trades.every(x => !('alloc' in x)));
});
t('stats do seed preservados', () => {
  const s = A.stats(D.trades);
  assert.equal(s.n, 139); assert.equal(s.settled, 139); assert.equal(s.open, 0);
  assert.equal(s.wins, 60); assert.equal(s.losses, 79);
  assert.ok(Math.abs(s.winrate - 60 / 139 * 100) < 1e-9);
});

// ---- resultado × sinal de R e preços
t('normalizeResultR mantém sinal coerente', () => {
  assert.equal(A.normalizeResultR('WIN', -1.5), 1.5);
  assert.equal(A.normalizeResultR('LOSS', '0.5'), -0.5);
  assert.equal(A.normalizeResultR('BE', 2), 0);
  assert.equal(A.normalizeResultR('OPEN', -1), 0);
  assert.equal(A.normalizeResultR('WIN', ''), null);
  assert.equal(A.resultFromR(0.2), 'WIN'); assert.equal(A.resultFromR(-0.2), 'LOSS'); assert.equal(A.resultFromR(0), 'BE');
});
t('calcR e inferência de direção pelos preços', () => {
  assert.equal(A.calcR({ dir: 'BUY', entry: 1.1, stop: 1.09, exit: 1.12 }), 2);
  assert.equal(A.calcR({ dir: 'SELL', entry: 1.1, stop: 1.11, exit: 1.09 }), 1);
  assert.equal(A.calcR({ entry: 100, stop: 99, exit: 98 }), -2);
  assert.equal(A.calcR({ entry: 100, stop: 100, exit: 98 }), null);
  assert.equal(A.inferDir('', 100, 99), 'BUY'); assert.equal(A.inferDir('', 100, 101), 'SELL');
  assert.equal(A.plannedRR({ dir: '', entry: 100, stop: 101, target: 97 }), 3);
});

// ---- trades em aberto
const sample = [
  { date: '2026-12-01', asset: 'EURUSD', result: 'WIN', r: 2 },
  { date: '2026-12-02', openDate: '2026-12-02', asset: 'XAUUSD', result: 'OPEN', r: 0 },
  { date: '2026-12-03', asset: 'US100', result: 'LOSS', r: -1 },
];
t('trades em aberto ficam fora da curva, winrate e drawdown', () => {
  const s = A.stats(sample);
  assert.equal(s.n, 3); assert.equal(s.settled, 2); assert.equal(s.open, 1); assert.equal(s.be, 0);
  assert.equal(s.sumR, 1); assert.equal(s.curve.length, 2); assert.equal(s.winrate, 50);
  assert.equal(s.maxDD, 1); assert.equal(s.curStreak, -1);
  assert.equal(A.monthlyGrid(sample).cells['2026-11'], 1);
});
t('empate não conta como vitória nem aberto', () => {
  const s = A.stats([...sample, { date: '2026-12-04', asset: 'GBPUSD', result: 'BE', r: 0 }]);
  assert.equal(s.be, 1); assert.equal(s.open, 1); assert.equal(s.closed, 2); assert.equal(s.settled, 3); assert.equal(s.winrate, 50);
});
t('duração de trade aberto corre até hoje', () => {
  const d = A.durations([{ date: '2026-12-01', openDate: '2026-12-01', result: 'OPEN', r: 0 }], '2026-12-06');
  assert.equal(d.nOpen, 1); assert.equal(d.avgOpen, 5);
});

// ---- proteção semanal / diária
t('weekSummary de segunda a domingo e limites em R', () => {
  // 06/12/2026 é domingo: semana de 30/11 a 06/12.
  const list = [
    { date: '2026-11-29', result: 'LOSS', r: -5 },              // domingo anterior: fora
    { date: '2026-12-01', result: 'LOSS', r: -1 },
    { date: '2026-12-03', result: 'LOSS', r: -1.5 },
    { date: '2026-12-06', result: 'LOSS', r: -0.5 },
    { date: '2026-12-04', result: 'OPEN', r: 0 },               // aberto não soma
  ];
  const w = A.weekSummary(list, '2026-12-06', { day: 1, week: 3 });
  assert.equal(w.monday, '2026-11-30'); assert.equal(w.sunday, '2026-12-06');
  assert.equal(w.n, 3); assert.equal(w.weekR, -3); assert.equal(w.todayR, -0.5);
  assert.equal(w.weekHit, true); assert.equal(w.weekLeft, 0);
  assert.equal(w.dayHit, false); assert.equal(w.dayUsed, 0.5); assert.equal(w.dayLeft, 0.5);
});

// ---- risco por setup sem contas + plano × execução
setSetting('baseRisk', 1); setSetting('setupRisk', { 3: 100, 2: 50, 1: 25 });
t('risco por setup calcula % efetivo sem conta', () => {
  assert.equal(D.setupRiskPct(3), 1); assert.equal(D.setupRiskPct(2), 0.5); assert.equal(D.setupRiskPct(1), 0.25);
  setSetting('baseRisk', 0.8);
  assert.equal(D.setupRiskPct(3), 0.8); assert.equal(D.setupRiskPct(2), 0.4);
  setSetting('setupRisk', { 3: 100 });
  assert.equal(D.setupRiskPct(2), null);
  setSetting('setupRisk', { 3: 100, 2: 50, 1: 25 }); setSetting('baseRisk', 1);
});
const planned = [
  { date: '2026-12-01', asset: 'A', dir: 'BUY', result: 'WIN', r: 1.5, entry: 100, stop: 99, target: 103, mfe: 3.2, level: 3, riskPct: 1 },
  { date: '2026-12-02', asset: 'B', dir: 'BUY', result: 'WIN', r: 3, entry: 100, stop: 99, target: 103, mfe: 3, level: 3, riskPct: 1 },
  { date: '2026-12-03', asset: 'C', dir: 'BUY', result: 'LOSS', r: -1, entry: 100, stop: 99, target: 103, mfe: 0.5, level: 3, riskPct: 2 },
];
t('planStats compara alvo planejado com saída real', () => {
  const p = A.planStats(planned);
  assert.equal(p.n, 3); assert.equal(p.winPlan, 3); assert.equal(p.winReal, 2.25);
  assert.equal(p.mfeN, 3); assert.equal(p.hit, 2); assert.equal(p.earlyWins, 1);
});
t('riskAdherence separa quem arriscou acima do setup', () => {
  const r = A.riskAdherence(planned, x => D.setupRiskPct(D.levelOf(x)));
  assert.equal(r.n, 3); assert.equal(r.ok, 2); assert.equal(r.over, 1);
  assert.equal(r.overStats.sumR, -1);
});

// ---- sequências e agregações
t('expectedWait', () => { assert.ok(Math.abs(A.expectedWait(0.5, 2) - 6) < 1e-9); });
t('grade mensal soma', () => {
  const g = A.monthlyGrid(D.trades); const total = Object.values(g.tot).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(total - A.stats(D.trades).sumR) < 1e-9);
});
t('cumByGroup termina no total', () => {
  const c = A.cumByGroup(D.trades, x => x.strategy, 3);
  c.series.forEach(s => assert.ok(Math.abs(s.data[s.data.length - 1] - s.total) < 0.011));
});

// ---- migração sem contas, desfazer e fotos do rascunho
t('replaceAll remove vínculos antigos de contas e restore desfaz exclusão', () => {
  const rec = D.add({ date: '2026-12-05', asset: 'TEST', result: 'WIN', r: 1, alloc: [{ acc: 'a1', risk: 1 }], photos: [{ id: 'p-x', label: 'Entrada' }] });
  assert.ok(!('alloc' in rec));
  D.remove(rec._id); assert.equal(D.byId(rec._id), undefined);
  D.restore(rec); assert.equal(D.byId(rec._id).asset, 'TEST');
  D.saveDraft({ photos: [{ id: 'p-draft', label: 'Entrada' }] });
  assert.ok(D.usedPhotoIds().has('p-x')); assert.ok(D.usedPhotoIds().has('p-draft'));
  D.clearDraft(); assert.ok(!D.usedPhotoIds().has('p-draft'));
  D.replaceAll(original);
  assert.equal(D.trades.length, 139);
});

// ---- exportação CSV (Excel pt-BR)
t('CSV usa ponto e vírgula, vírgula decimal e escapa aspas/quebras', () => {
  const csv = tradesToCSV([{
    date: '2026-12-01', openDate: '2026-11-28', asset: 'EURUSD', dir: 'BUY', result: 'WIN', r: 1.5,
    entry: 1.1, stop: 1.09, target: 1.13, exit: 1.115, mfe: 2, level: 3, riskPct: 1,
    strategy: 'Pullback D1', category: 'FOREX', conf: ['COT'], tags: [], notes: 'Disse "sim"; ok\nlinha 2', photos: [],
  }]);
  assert.ok(csv.startsWith('\uFEFFFechamento;Abertura;Ativo;'));
  assert.ok(csv.includes('01/12/2026;28/11/2026;EURUSD;Compra;Ganho;1,5;A;'));
  assert.ok(csv.includes(';1,1;1,09;1,13;1,115;3;2;'));
  assert.ok(csv.includes('"Disse ""sim""; ok\nlinha 2"'));
  const openCsv = tradesToCSV([{ date: '2026-12-01', asset: 'XAUUSD', dir: 'SELL', result: 'OPEN', r: 0 }]);
  assert.ok(openCsv.includes(';XAUUSD;Venda;Em aberto;;'));
});

// ---- backup automático: impressão digital e prévia
t('impressão digital ignora status do Drive e rascunho, mas pega trade/ajuste/foto', () => {
  const trades = [{ _id: 't1', date: '2026-12-01', asset: 'EURUSD', result: 'WIN', r: 2, photos: [{ id: 'p1' }] }];
  const base = { baseRisk: 1, driveFolderUri: 'content://a', driveLastAt: 'x', tradeDraft: { a: 1 }, lastBackupAt: '2026-12-01' };
  const fp = B.backupFingerprint(trades, base, ['p1']);
  // gravar status/pasta do backup não dispara outro backup
  assert.equal(B.backupFingerprint(trades, { ...base, driveLastAt: 'y', driveLastError: 'e', tradeDraft: null }, ['p1']), fp);
  assert.notEqual(B.backupFingerprint([{ ...trades[0], r: 1 }], base, ['p1']), fp);
  assert.notEqual(B.backupFingerprint(trades, { ...base, baseRisk: 0.5 }, ['p1']), fp);
  assert.notEqual(B.backupFingerprint(trades, base, ['p1', 'p2']), fp);
  assert.equal(B.backupFingerprint(trades, base, ['p1']), fp); // estável
});
t('ajustes do aparelho não viajam no backup e prévia valida o arquivo', () => {
  const portable = B.portableSettings({ baseRisk: 1, driveFolderUri: 'u', tradeDraft: {}, lastBackupAt: 'd' });
  assert.deepEqual(portable, { baseRisk: 1 });
  const prev = B.backupPreview({ app: 'diario-de-trades', v: 2, at: '2027-01-01T10:00:00Z', trades: sample, photos: { p1: 'data:,', p2: 'data:,' } });
  assert.equal(prev.trades, 3); assert.equal(prev.photos, 2); assert.equal(prev.at, '2027-01-01T10:00:00Z');
  assert.throws(() => B.backupPreview({ trades: [{ date: 'x', asset: '', result: 'WIN' }] }));
  assert.throws(() => B.backupPreview(null));
});

console.log(`\n${ok}/${total} testes ok`);
