// Aba Ajustes: backup e restauração (com fotos), exportação CSV, risco, limites, listas e sobre.
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import pkg from '../../package.json';
import * as D from '../data.js';
import * as P from '../photos.js';
import { tradesToCSV } from '../export.js';
import { esc, num, todayISO, fmtDateFull, parseNum, daysBetween } from '../util.js';
import { icon } from '../icons.js';
import { acts, toast, openSheet, confirmSheet } from '../ui.js';
import { setSetting, getSetting } from '../store.js';
import { buildBackup, applyBackup, backupName } from '../backup.js';
import { driveState, pickDriveFolder, runDriveBackup, setDriveAuto, readDriveBackup, restoreDriveBackup, DRIVE_FILE } from '../driveBackup.js';
import { redraw } from '../state.js';
import { confList, tagList } from './form.js';

const mb = b => num(b / 1048576, b < 10485760 ? 1 : 0) + ' MB';
const fp = v => String(+(+v).toFixed(3)).replace('.', ',');
const riskSummary = () => {
  const parts = [3, 2, 1].map(n => `${D.LEVEL_NAME[n]} ${D.setupRiskPct(n) !== null ? fp(D.setupRiskPct(n)) + '%' : '—'}`);
  return `Normal ${fp(D.baseRisk())}% · ${parts.join(' · ')}`;
};
const limitsSummary = () => {
  const l = D.riskLimits();
  if (!l.day && !l.week) return 'Aviso no Painel ao chegar no limite de perda';
  return [l.day ? `Dia −${fp(l.day)}R` : '', l.week ? `Semana −${fp(l.week)}R` : ''].filter(Boolean).join(' · ');
};

// ---------- backup automático no Drive ----------
const fmtBytes = b => (b < 1024 ? `${b} B` : b < 1048576 ? `${num(b / 1024, 0)} KB` : mb(b));
const fmtWhen = iso => {
  const d = new Date(iso);
  return isNaN(d) ? '' : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};
function driveSection() {
  const st = driveState();
  if (!st.native) {
    return `<section class="card"><div class="sec-head"><h3>Backup automático no Drive</h3></div>
      <p class="hint">Disponível no app Android: você escolhe uma pasta do Drive uma vez e o backup completo, com fotos, é gravado nela sozinho a cada mudança.</p></section>`;
  }
  if (!st.uri) {
    return `<section class="card"><div class="sec-head"><h3>Backup automático no Drive</h3></div>
      <p class="hint">Escolha uma pasta do seu Drive uma única vez, sem login dentro do app. Depois, toda vez que um trade, foto ou ajuste mudar, o backup completo é gravado nela sozinho e o Drive sincroniza quando houver internet.</p>
      <button type="button" class="btn wide" data-act="drive-pick">${icon('up', 18)}Escolher pasta do Drive</button></section>`;
  }
  const info = st.lastInfo;
  const status = st.busy
    ? 'Gravando backup na pasta…'
    : st.lastAt
      ? `Último backup automático em ${fmtWhen(st.lastAt)}${info ? ` · ${info.trades} trades · ${info.photos} ${info.photos === 1 ? 'foto sua' : 'fotos suas'} · ${fmtBytes(info.bytes)}` : ''}`
      : 'Ainda não houve backup automático nesta pasta.';
  return `<section class="card"><div class="sec-head"><h3>Backup automático no Drive</h3><span class="pill">${st.auto ? 'ligado' : 'desligado'}</span></div>
    <p class="hint bk-stat">Pasta: <b>${esc(st.folder || 'Pasta escolhida')}</b><i class="sep"></i>arquivo ${esc(DRIVE_FILE)}</p>
    <p class="hint">${esc(status)}</p>
    ${st.lastError ? `<p class="hint warn">${esc(st.lastError)}</p>` : ''}
    <button type="button" class="btn wide" data-act="drive-now" ${st.busy ? 'disabled' : ''}>${icon('up', 18)}Fazer backup agora</button>
    <button type="button" class="btn ghost wide" data-act="drive-restore">${icon('down', 18)}Restaurar do Drive</button>
    <div class="split-actions"><button type="button" class="link" data-act="drive-pick">Trocar pasta</button><button type="button" class="link" data-act="drive-toggle">${st.auto ? 'Desligar automático' : 'Ligar automático'}</button></div></section>`;
}

// ---------- arquivo para fora do app ----------
async function shareFile(name, text, title, mime = 'application/json') {
  if (Capacitor.isNativePlatform()) {
    const r = await Filesystem.writeFile({ path: name, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
    await Share.share({ title, url: r.uri, dialogTitle: title });
    return;
  }
  const file = new File([text], name, { type: mime });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title }); return; }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

// ---------- aba ----------
let cfgSeq = 0;
export async function renderConfig() {
  const seq = ++cfgSeq;
  $('#view').innerHTML = `<header class="top"><div><h1>Ajustes</h1><p class="sub">Seus dados, risco e listas</p></div></header><div id="cfg-body"><div class="card"><p class="hint">Calculando espaço usado…</p></div></div>`;
  const [info, stored] = await Promise.all([P.storageInfo(), P.storedCount()]);
  if (seq !== cfgSeq || $('#view').dataset.view !== 'ajustes' || !$('#cfg-body')) return;
  const pending = D.pendingLinks().length;
  const lastBk = getSetting('lastBackupAt', ''), daysBk = lastBk ? daysBetween(lastBk, todayISO()) : null;
  const drv = driveState();
  const bkWarn = D.trades.length > 0 && (daysBk === null || daysBk >= 14) && !(drv.uri && drv.lastAt && !drv.lastError);
  $('#cfg-body').innerHTML = `
    ${driveSection()}

    <section class="card"><div class="sec-head"><h3>Backup e planilha</h3>${lastBk ? `<span class="pill">último ${fmtDateFull(lastBk).slice(0, 5)}</span>` : ''}</div>
      <p class="hint bk-stat"><b>${D.trades.length}</b> trades<i class="sep"></i><b>${stored}</b> ${stored === 1 ? 'foto sua' : 'fotos suas'}</p>
      <p class="hint ${bkWarn ? 'warn' : ''}">${lastBk
        ? `${bkWarn ? 'Faz mais de 2 semanas do último backup. ' : ''}Último backup salvo em ${fmtDateFull(lastBk)}.`
        : 'Tudo fica só neste aparelho. Se desinstalar o app sem backup, os dados vão junto.'}</p>
      <button type="button" class="btn wide" data-act="bk-save" data-p="1">${icon('share', 18)}Salvar backup com fotos</button>
      <button type="button" class="btn ghost wide" data-act="bk-save" data-p="0">${icon('up', 18)}Salvar backup leve, sem fotos</button>
      <button type="button" class="btn ghost wide" data-act="bk-load">${icon('down', 18)}Restaurar de um arquivo</button>
      <div class="split-actions"><button type="button" class="link" data-act="bk-paste">Colar texto do backup</button><button type="button" class="link" data-act="csv-save">${icon('sheet', 15)} Exportar CSV (Excel)</button></div></section>

    <section class="card"><div class="sec-head"><h3>Gestão de risco</h3></div>
      <button type="button" class="lrow" data-act="risk-setup"><i class="lic">${icon('layers', 18)}</i><div class="mid"><div class="a">Risco por setup</div><div class="b2">${esc(riskSummary())}</div></div>${icon('chev', 18)}</button>
      <button type="button" class="lrow" data-act="risk-limits"><i class="lic">${icon('shield', 18)}</i><div class="mid"><div class="a">Limites de perda em R</div><div class="b2">${esc(limitsSummary())}</div></div>${icon('chev', 18)}</button></section>

    <section class="card"><div class="sec-head"><h3>Fotos e espaço</h3></div>
      <div class="kvl"><div><span>Trades com foto</span><b class="num">${D.trades.filter(t => (t.photos || []).length).length} de ${D.trades.length}</b></div>
        ${info && info.quota ? `<div><span>Espaço usado no aparelho</span><b class="num">${mb(info.used)} <small class="mut">de ${mb(info.quota)}</small></b></div>` : ''}</div>
      ${pending ? `<p class="hint" style="margin-top:12px">${pending} ${pending === 1 ? 'trade ainda tem' : 'trades ainda têm'} só o link do TradingView, sem foto.</p><button type="button" class="btn ghost wide" data-act="tv-all">Baixar os prints dos links</button>` : ''}
      <button type="button" class="btn ghost wide" data-act="ph-clean">Liberar espaço de fotos sem uso</button></section>

    <section class="card"><div class="sec-head"><h3>Listas do formulário</h3></div>
      <button type="button" class="lrow" data-act="list-conf"><i class="lic">${icon('layers', 18)}</i><div class="mid"><div class="a">Confluências</div><div class="b2">${confList().length} marcações a favor do trade</div></div>${icon('chev', 18)}</button>
      <button type="button" class="lrow" data-act="list-tags"><i class="lic">${icon('flag', 18)}</i><div class="mid"><div class="a">Erros e desvios</div><div class="b2">${tagList().length} marcações de erro</div></div>${icon('chev', 18)}</button></section>

    <section class="card"><div class="sec-head"><h3>Sobre</h3></div>
      <p class="hint">Diário de Trades<i class="sep"></i>versão ${esc(pkg.version)}<br>Seus dados ficam no aparelho e, se você escolher a pasta, no backup automático do seu Drive. O app só acessa a internet quando você pede para baixar o print de um link do TradingView.</p></section>`;
}
const $ = (s, r = document) => r.querySelector(s);
const refreshCfg = () => {
  const v = $('#view')?.dataset.view;
  if (v === 'ajustes') renderConfig();
  else if (v === 'painel' || v === 'trades' || v === 'stats') redraw();
  // Em "novo", o próprio formulário ouve dt:risk sem ser desmontado.
};
acts.settings = () => acts.go({ dataset: { v: 'ajustes' } });
// status do backup automático muda fora da tela: atualiza Ajustes se ela estiver aberta
window.addEventListener('dt:drive', () => { if ($('#view')?.dataset.view === 'ajustes') renderConfig(); });

// ---------- ações do backup no Drive ----------
acts['drive-pick'] = async el => {
  el.disabled = true;
  try {
    const r = await pickDriveFolder();
    if (r.cancelled) return;
    toast(`Pasta escolhida e primeiro backup gravado ✓`);
  } catch (e) { toast(String(e.message || 'Não consegui usar essa pasta').slice(0, 140), 4000); }
  finally { refreshCfg(); }
};
acts['drive-now'] = async el => {
  el.disabled = true; el.textContent = 'Gravando…';
  try {
    const r = await runDriveBackup({ force: true });
    toast(`Backup gravado: ${r.trades} trades, ${r.photos} fotos ✓`);
  } catch (e) { toast(String(e.message || 'Não consegui gravar o backup').slice(0, 140), 4000); }
  finally { refreshCfg(); }
};
acts['drive-toggle'] = () => {
  const on = !driveState().auto;
  setDriveAuto(on);
  toast(on ? 'Backup automático ligado ✓' : 'Backup automático desligado');
  refreshCfg();
};
acts['drive-restore'] = async el => {
  el.disabled = true; el.textContent = 'Lendo a pasta…';
  try {
    const { data, preview } = await readDriveBackup();
    const when = preview.at ? ` de ${fmtWhen(preview.at)}` : '';
    const ok = await confirmSheet({
      title: 'Restaurar o backup do Drive?',
      text: `Backup${when}: ${preview.trades} trades${preview.photos ? `, ${preview.photos} fotos` : ''}. Isso substitui os trades atuais. Antes, o estado atual é guardado na mesma pasta, em diario-trades-antes-de-restaurar.json.`,
      ok: 'Restaurar', danger: true,
    });
    if (!ok) return;
    const r = await restoreDriveBackup(data);
    toast(`${r.trades} trades restaurados do Drive ✓`);
    redraw();
  } catch (e) { toast(String(e.message || 'Não consegui restaurar').slice(0, 160), 4500); }
  finally { refreshCfg(); }
};

// ---------- backup ----------
const isCancel = e => /cancel|abort|dismiss/i.test(String(e && (e.message || e)));
acts['bk-save'] = async el => {
  const full = el.dataset.p === '1';
  el.disabled = true; const t0 = el.innerHTML; el.textContent = 'Preparando…';
  try {
    const b = await buildBackup(full);
    await shareFile(backupName(full ? '' : '-leve'), JSON.stringify(b), 'Guardar backup do Diário de Trades');
    setSetting('lastBackupAt', todayISO());
    toast(full ? 'Backup com fotos pronto ✓' : 'Backup leve pronto ✓');
    refreshCfg();
  } catch (e) { if (!isCancel(e)) toast('Não consegui gerar o backup'); }
  if (el.isConnected) { el.disabled = false; el.innerHTML = t0; }
};
acts['csv-save'] = async el => {
  if (!D.trades.length) { toast('Não há trades para exportar'); return; }
  el.disabled = true;
  try {
    await shareFile(`diario-trades-${todayISO()}.csv`, tradesToCSV(D.trades), 'Exportar trades para planilha', 'text/csv;charset=utf-8');
    toast(`${D.trades.length} trades exportados ✓`);
  } catch (e) { if (!isCancel(e)) toast('Não consegui exportar a planilha'); }
  if (el.isConnected) el.disabled = false;
};
async function confirmImport(d) {
  const old = Array.isArray(d), list = old ? d : (d && d.trades);
  if (!Array.isArray(list)) { toast('Esse arquivo não parece um backup do Diário'); return; }
  const nPh = !old && d.photos && typeof d.photos === 'object' ? Object.keys(d.photos).length : 0;
  const ok = await confirmSheet({
    title: 'Restaurar este backup?',
    text: `${list.length} trades${nPh ? `, ${nPh} fotos` : ''}. Isso substitui os trades atuais do app.`,
    ok: 'Restaurar', danger: true,
  });
  if (!ok) return;
  try { const r = await applyBackup(d); toast(`${r.trades} trades restaurados ✓`); redraw(); }
  catch (e) { toast(String(e.message || 'Backup inválido').slice(0, 100), 3500); }
}
acts['bk-load'] = () => {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json,text/plain';
  inp.onchange = async () => {
    const f = inp.files && inp.files[0]; if (!f) return;
    try { await confirmImport(JSON.parse(await f.text())); } catch { toast('Não consegui ler esse arquivo'); }
  };
  inp.click();
};
acts['bk-paste'] = () => {
  const body = openSheet(`<h2>Colar o backup</h2><p class="hint" style="margin:-6px 0 12px">Cole o texto do arquivo de backup. Você confirma antes de substituir os dados.</p>
    <textarea class="inp" id="bk-txt" style="min-height:150px" placeholder='{"app":"diario-de-trades",…}'></textarea><div class="btns-r"><button type="button" class="btn" id="bk-go">Continuar</button></div>`);
  body.querySelector('#bk-go').onclick = async () => {
    let d; try { d = JSON.parse(body.querySelector('#bk-txt').value); } catch { toast('Texto inválido'); return; }
    body.close(); await confirmImport(d);
  };
};

// ---------- prints dos links / espaço ----------
acts['tv-all'] = async el => {
  const todo = D.pendingLinks(); if (!todo.length) return;
  el.disabled = true; let ok = 0, bad = 0;
  for (let i = 0; i < todo.length; i++) {
    el.textContent = `Baixando ${i + 1} de ${todo.length}…`;
    try { const ref = await P.importTV(todo[i].link); D.update(todo[i]._id, { photos: [{ ...ref, label: 'Entrada' }] }); P.pending.delete(ref.id); ok++; } catch { bad++; }
  }
  toast(bad ? `${ok} baixados, ${bad} falharam` : `${ok} prints salvos ✓`);
};
acts['ph-clean'] = async () => { await P.gc(D.usedPhotoIds()); toast('Espaço liberado ✓'); refreshCfg(); };

// ---------- risco por setup (sem contas) ----------
const RISK_PRESETS = [
  { t: 'Conservador', d: '100 · 50 · 25', v: [100, 50, 25] },
  { t: 'Moderado', d: '100 · 75 · 50', v: [100, 75, 50] },
  { t: 'Mesmo risco', d: '100 · 100 · 100', v: [100, 100, 100] },
];
acts['risk-setup'] = () => {
  const cur = D.setupRiskMap(), base = D.baseRisk();
  const body = openSheet(`<h2>Risco por setup</h2>
    <p class="hint" style="margin:-6px 0 12px">Defina seu risco normal por trade e quanto dele usar em cada setup. A sugestão aparece no formulário e em Stats.</p>
    <label class="fld"><span>Risco normal por trade (Setup A = 100%)</span><div class="inp-wrap"><input class="inp num" id="rs-base" inputmode="decimal" value="${String(base).replace('.', ',')}" autocomplete="off"><em>%</em></div></label>
    <div class="qsub">Modelos rápidos (A · B · C)</div>
    <div class="qchips pick" id="rs-presets">${RISK_PRESETS.map((p, i) => `<button type="button" data-preset="${i}">${p.t} <small class="cnt">${p.d}</small></button>`).join('')}</div>
    <div class="qsub">Multiplicador de cada setup (% do risco normal)</div>
    ${[3, 2, 1].map(n => `<div class="rs-row"><span><span class="lvb l${n}">${D.LEVEL_NAME[n]}</span>${D.setupName(n)}</span><div class="rs-in"><input class="inp sm num" data-s="${n}" inputmode="decimal" value="${cur[n] ?? ''}" placeholder="${n === 3 ? '100' : 'vazio'}" autocomplete="off"><em>%</em></div></div>`).join('')}
    <div class="calc-box" id="rs-ex" style="margin-top:12px"></div>
    <button type="button" class="btn" id="rs-ok" style="margin-top:14px">Concluir</button>`,
    { onClose: () => { refreshCfg(); window.dispatchEvent(new Event('dt:risk')); } });
  const baseIn = body.querySelector('#rs-base'), ins = [...body.querySelectorAll('[data-s]')];
  const save = () => {
    const b = parseNum(baseIn.value);
    if (b !== null && b > 0 && b <= 100) setSetting('baseRisk', +b.toFixed(3));
    const next = {};
    ins.forEach(x => { const v = parseNum(x.value); if (v !== null && v > 0 && v <= 500) next[x.dataset.s] = +v.toFixed(2); });
    setSetting('setupRisk', next);
    const bOk = D.baseRisk();
    body.querySelector('#rs-ex').innerHTML = '<span>Risco efetivo por trade</span><b>' + [3, 2, 1].map(n => {
      const v = b > 0 && b <= 100 ? D.setupRiskOf(n) : null;
      return v !== null ? `${D.LEVEL_NAME[n]} ${fp(bOk * v / 100)}%` : `${D.LEVEL_NAME[n]} —`;
    }).join(' · ') + '</b>';
  };
  baseIn.addEventListener('input', save);
  ins.forEach(i => i.addEventListener('input', save));
  body.querySelectorAll('[data-preset]').forEach(btn => btn.onclick = () => {
    const p = RISK_PRESETS[+btn.dataset.preset];
    ins.forEach((inp, i) => { inp.value = String(p.v[i]); });
    body.querySelectorAll('[data-preset]').forEach(x => x.classList.toggle('on', x === btn));
    save();
  });
  body.querySelector('#rs-ok').onclick = () => { save(); body.close(); };
  save();
};

// ---------- limites de perda diária / semanal ----------
acts['risk-limits'] = () => {
  const l = D.riskLimits();
  const body = openSheet(`<h2>Limites de perda em R</h2>
    <p class="hint" style="margin:-6px 0 12px">O Painel avisa quando suas perdas fechadas chegarem perto do limite do dia (hoje) ou da semana (segunda a domingo). Deixe vazio ou 0 para desligar.</p>
    <div class="row2">
      <label class="fld"><span>Limite no dia</span><div class="inp-wrap"><input class="inp num" id="lm-day" inputmode="decimal" value="${l.day || ''}" placeholder="ex.: 2" autocomplete="off"><em>R</em></div></label>
      <label class="fld"><span>Limite na semana</span><div class="inp-wrap"><input class="inp num" id="lm-week" inputmode="decimal" value="${l.week || ''}" placeholder="ex.: 4" autocomplete="off"><em>R</em></div></label>
    </div>
    <div class="qchips pick"><button type="button" data-lm="1,2">Leve: 1R / 2R</button><button type="button" data-lm="2,4">Padrão: 2R / 4R</button><button type="button" data-lm="3,6">Amplo: 3R / 6R</button></div>
    <p class="hint" id="lm-msg">Informe valores positivos: 2 significa parar ao chegar em −2R.</p>
    <button type="button" class="btn" id="lm-ok" style="margin-top:12px">Salvar limites</button>`);
  const dIn = body.querySelector('#lm-day'), wIn = body.querySelector('#lm-week');
  body.querySelectorAll('[data-lm]').forEach(b => b.onclick = () => {
    const [d, w] = b.dataset.lm.split(','); dIn.value = d; wIn.value = w;
    body.querySelectorAll('[data-lm]').forEach(x => x.classList.toggle('on', x === b));
  });
  body.querySelector('#lm-ok').onclick = () => {
    const d = parseNum(dIn.value) || 0, w = parseNum(wIn.value) || 0;
    if (d < 0 || w < 0 || d > 100 || w > 500) { toast('Use valores positivos (ex.: 2 para −2R)'); return; }
    if (d && w && w < d) { toast('O limite da semana normalmente é maior ou igual ao do dia'); return; }
    setSetting('limitDayR', +d.toFixed(2)); setSetting('limitWeekR', +w.toFixed(2));
    body.close(); redraw(); toast('Limites atualizados ✓');
  };
};

// ---------- listas ----------
function listSheet(title, key, get, defaults) {
  const body = openSheet('<div id="ls"></div>', { onClose: refreshCfg });
  const draw = () => {
    const items = get();
    body.querySelector('#ls').innerHTML = `<h2>${title}</h2><p class="hint" style="margin:-8px 0 12px">Toque num item para remover.</p><div class="qchips pick wrap">${items.map(x => `<button type="button" class="on" data-x="${esc(x)}">${esc(x)}<span>${icon('x', 14)}</span></button>`).join('') || '<span class="hint">Nenhum item.</span>'}</div>
      <div class="add-row"><input class="inp" id="ls-in" placeholder="Novo item" autocomplete="off"><button type="button" class="btn sm" id="ls-add">Adicionar</button></div>
      <button type="button" class="link center" id="ls-def">Restaurar padrão</button>`;
    body.querySelectorAll('[data-x]').forEach(b => b.onclick = () => { setSetting(key, get().filter(x => x !== b.dataset.x)); draw(); });
    const inp = body.querySelector('#ls-in');
    const add = () => {
      const v = inp.value.trim(); if (!v) return;
      if (get().some(x => x.toLowerCase() === v.toLowerCase())) { toast('Esse item já existe'); return; }
      setSetting(key, [...get(), v]); draw(); body.querySelector('#ls-in').focus();
    };
    body.querySelector('#ls-add').onclick = add;
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') add(); });
    body.querySelector('#ls-def').onclick = () => { setSetting(key, [...defaults]); draw(); };
  };
  draw();
}
acts['list-conf'] = () => listSheet('Confluências', 'confList', confList, D.DEFAULT_CONF);
acts['list-tags'] = () => listSheet('Erros e desvios', 'tagList', tagList, D.DEFAULT_TAGS);
