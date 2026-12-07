// Exportação em CSV compatível com Excel em português (separador ";", decimal com vírgula e UTF-8 BOM).
import * as D from './data.js';
import { inferDir, plannedRR } from './analytics.js';
import { fmtDateFull } from './util.js';

const dec = v => (v === null || v === undefined || v === '' || isNaN(+v) ? '' : String(+v).replace('.', ','));
export const csvCell = v => {
  const s = String(v ?? '');
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const RESULT_LABEL = { OPEN: 'Em aberto', WIN: 'Ganho', LOSS: 'Perda', BE: 'Empate' };

export function tradesToCSV(list) {
  const head = [
    'Fechamento', 'Abertura', 'Ativo', 'Direção', 'Situação', 'Resultado (R)',
    'Setup', 'Mais ou menos', 'Risco normal (%)', 'Risco sugerido (%)', 'Risco usado (%)',
    'Estratégia', 'Categoria', 'Entrada', 'Stop', 'Alvo', 'Saída', 'RR planejado', 'Chegou a (R)',
    'Execução', 'Estado emocional', 'Confluências', 'Erros e desvios', 'Fotos', 'Notas',
  ];
  const rows = list.map(t => {
    const lv = D.levelOf(t), sug = lv ? D.setupRiskPct(lv) : null;
    const rr = plannedRR(t);
    const ex = D.EXECUTIONS.find(x => x.k === t.exec), mood = D.MOODS.find(x => x.k === t.mood);
    return [
      t.result === 'OPEN' ? '' : fmtDateFull(t.date),
      fmtDateFull(t.openDate || (t.result === 'OPEN' ? t.date : '')),
      t.asset,
      inferDir(t.dir, t.entry, t.stop) === 'BUY' ? 'Compra' : inferDir(t.dir, t.entry, t.stop) === 'SELL' ? 'Venda' : '',
      RESULT_LABEL[t.result] || t.result || '',
      t.result === 'OPEN' ? '' : dec(+t.r || 0),
      lv ? D.LEVEL_NAME[lv] : '',
      D.weakText(t),
      dec(D.baseRisk()),
      dec(sug),
      dec(t.riskPct),
      t.strategy || '',
      t.category || '',
      dec(t.entry), dec(t.stop), dec(t.target), dec(t.exit),
      dec(rr !== null ? +rr.toFixed(2) : null),
      dec(t.mfe),
      ex ? ex.t : (t.grade ? `Nota ${t.grade} (antigo)` : ''),
      mood ? mood.t : '',
      (t.conf || []).join(', '),
      (t.tags || []).join(', '),
      (t.photos || []).length,
      t.notes || '',
    ];
  });
  return '\uFEFF' + [head, ...rows].map(r => r.map(csvCell).join(';')).join('\r\n');
}
