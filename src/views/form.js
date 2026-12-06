// Formulário do trade: essenciais, fotos, rascunho automático e blocos opcionais (preços, confluências, psicologia).
import * as D from '../data.js';
import * as A from '../analytics.js';
import * as P from '../photos.js';
import { esc, fmtR, todayISO, parseNum, debounce, validISO } from '../util.js';
import { icon } from '../icons.js';
import { toast, openSheet } from '../ui.js';
import { getSetting, setSetting } from '../store.js';
import { openLightbox } from '../lightbox.js';

const fp = v => String(+(+v).toFixed(3)).replace('.', ',');
const strList = (v, def) => (Array.isArray(v) ? v.filter(x => typeof x === 'string' && x.trim()) : def);
export const confList = () => strList(getSetting('confList', D.DEFAULT_CONF), D.DEFAULT_CONF);
export const tagList = () => strList(getSetting('tagList', D.DEFAULT_TAGS), D.DEFAULT_TAGS);

/** Prepara um trade em aberto para receber o fechamento hoje, preservando a data de entrada. */
export function closingState(t) {
  const today = todayISO();
  return { ...t, result: '', r: '', exit: undefined, date: today > t.date ? today : t.date, openDate: t.openDate || t.date };
}

export function formHTML(t = {}, { closing = false } = {}) {
  const assets = D.uniq('asset'); const counts = D.countBy('asset');
  const top = [...assets].sort((a, b) => (counts[b] || 0) - (counts[a] || 0)).slice(0, 10);
  const strats = Object.entries(D.countBy('strategy')).sort((a, b) => b[1] - a[1]).map(x => x[0]);
  const cats = Object.entries(D.countBy('category')).sort((a, b) => b[1] - a[1]).map(x => x[0]);
  const has = k => t[k] !== undefined && t[k] !== null && t[k] !== '';
  const res = closing ? '' : (t.result || '');
  const dir = A.inferDir(t.dir, t.entry, t.stop);
  const isOpen = res === 'OPEN';
  const openPrices = closing || isOpen || ['openDate', 'entry', 'stop', 'target', 'exit', 'mfe', 'riskPct'].some(has);
  const openConf = (t.conf && t.conf.length) || (t.tags && t.tags.length);
  const openPsy = t.mood || t.exec || t.grade;
  const curAsset = (t.asset || '').toUpperCase();
  const RES = [['OPEN', 'Aberto', 'o'], ['WIN', 'Ganho', 'w'], ['LOSS', 'Perda', 'l'], ['BE', 'Empate', 'b']];
  return `
  <div class="f-sec">
    <div class="row2">
      <label class="fld"><span id="f-datelbl">${isOpen ? 'Data de entrada' : 'Data'}</span><input class="inp" id="f-date" type="date" value="${esc(t.date || todayISO())}"></label>
      <label class="fld"><span>Ativo</span><input class="inp" id="f-asset" value="${esc(t.asset || '')}" placeholder="EURUSD" autocapitalize="characters" autocomplete="off" list="f-asset-dl" aria-describedby="e-asset"><datalist id="f-asset-dl">${assets.map(a => `<option value="${esc(a)}">`).join('')}</datalist></label>
    </div>
    <div class="f-err" id="e-asset" hidden></div>
    <div class="qchips pick f-quick" id="f-assets">${top.map(a => `<button type="button" class="${curAsset === a.toUpperCase() ? 'on' : ''}" data-fa="${esc(a)}">${esc(a)}</button>`).join('')}</div>
    <div class="fld"><span>Situação / resultado</span>
      <div class="seg seg4" id="f-res" role="group" aria-label="Situação ou resultado">
        ${RES.map(([k, lbl, c]) => `<button type="button" class="${c} ${res === k ? 'on' : ''}" data-r="${k}" aria-pressed="${res === k}">${lbl}</button>`).join('')}
      </div>
      <div class="f-err" id="e-res" hidden></div>
    </div>
    <div class="open-note" id="f-openbox" ${isOpen ? '' : 'hidden'}>
      <i>${icon('clock', 19)}</i><div><b>Trade em andamento</b><p class="hint">Preencha entrada, stop e alvo em “Preços, tempo e risco”. Ele entra no resultado só quando for fechado.</p></div>
    </div>
    <div class="fld"><span>Direção <small class="mut" id="f-dirhint"></small></span>
      <div class="seg" id="f-dir" role="group" aria-label="Direção">
        <button type="button" class="c ${dir === 'BUY' ? 'on' : ''}" data-d="BUY" aria-pressed="${dir === 'BUY'}">Compra</button>
        <button type="button" class="c ${dir === 'SELL' ? 'on' : ''}" data-d="SELL" aria-pressed="${dir === 'SELL'}">Venda</button>
      </div></div>
    <div class="fld"><span>Setup</span>
      <div class="seg lvl" id="f-lvl" role="group" aria-label="Força do setup">${[3, 2, 1].map(n => `<button type="button" class="c ${D.levelOf(t) === n ? 'on' : ''}" data-lv="${n}" aria-pressed="${D.levelOf(t) === n}">${D.setupName(n)}</button>`).join('')}</div>
      <div class="qsub">O que está mais ou menos?</div>
      <div class="qchips warn" id="f-lweak">${D.QUAL_ITEMS.map(c => `<button type="button" class="${(t.lvlWeak || []).includes(c.k) ? 'on' : ''}" data-lw="${c.k}" aria-pressed="${(t.lvlWeak || []).includes(c.k)}">${c.t}</button>`).join('')}</div>
      <p class="hint">Nenhum = Setup A, um = B, dois ou três = C. Ou toque direto no setup.</p>
      <div class="rsug" id="f-rsug"></div></div>
    <div class="fld" id="f-rbox" ${isOpen ? 'hidden' : ''}><span>Resultado em R</span>
      <div class="stepper">
        <button type="button" id="f-minus" aria-label="Diminuir meio R">−</button>
        <input class="inp num" id="f-r" type="text" inputmode="decimal" value="${res === 'OPEN' ? '' : (t.r ?? '')}" placeholder="0" autocomplete="off" aria-describedby="f-rsign e-r">
        <button type="button" id="f-plus" aria-label="Aumentar meio R">+</button>
      </div>
      <div class="qchips pick f-rquick" id="f-rquick"></div>
      <div class="f-hint" id="f-rsign" hidden></div>
      <div class="f-hint calc-line" id="f-rcalc" hidden></div>
      <div class="f-err" id="e-r" hidden></div></div>
    <div class="f-pair">
      <div><label class="fld"><span>Estratégia</span><input class="inp" id="f-strat" value="${esc(t.strategy || '')}" placeholder="${esc(strats[0] || 'Pullback D1')}" autocomplete="off"></label>
        <div class="qchips pick f-quick" id="f-strats">${strats.map(s => `<button type="button" class="${t.strategy === s ? 'on' : ''}" data-fs="${esc(s)}">${esc(s)}</button>`).join('')}</div></div>
      <div><label class="fld"><span>Categoria</span><input class="inp" id="f-cat" value="${esc(t.category || '')}" placeholder="${esc(cats[0] || 'Forex')}" autocomplete="off"></label>
        <div class="qchips pick f-quick" id="f-cats">${cats.map(c => `<button type="button" class="${t.category === c ? 'on' : ''}" data-fc="${esc(c)}">${esc(c)}</button>`).join('')}</div></div>
    </div>
  </div>

  <div class="f-sec">
    <div class="f-title"><h3>Fotos</h3><small id="f-phn"></small></div>
    <div class="ph-grid" id="f-photos"></div>
    <div class="ph-actions">
      <button type="button" class="btn ghost sm" id="ph-add">${icon('plus', 18)} Da galeria</button>
      <button type="button" class="btn ghost sm" id="ph-link">${icon('link', 18)} Link TradingView</button>
    </div>
    <input type="file" id="ph-file" accept="image/*" multiple hidden>
  </div>

  <div class="f-sec acc-group">
    <details class="acc" id="d-prices" ${openPrices ? 'open' : ''}><summary><span>Preços, tempo e risco</span><em id="s-prices"></em>${icon('chev')}</summary>
      <div class="acc-body">
        <div class="row2">
          <label class="fld"><span>Entrada</span><input class="inp num" id="f-entry" inputmode="decimal" value="${has('entry') ? t.entry : ''}" placeholder="1,08500" autocomplete="off"></label>
          <label class="fld"><span>Stop</span><input class="inp num" id="f-stop" inputmode="decimal" value="${has('stop') ? t.stop : ''}" placeholder="1,08000" autocomplete="off" aria-describedby="e-stop"></label>
        </div>
        <div class="f-err" id="e-stop" hidden></div>
        <div class="row2">
          <label class="fld"><span>Alvo</span><input class="inp num" id="f-target" inputmode="decimal" value="${has('target') ? t.target : ''}" placeholder="1,09500" autocomplete="off"></label>
          <label class="fld"><span>Saída</span><input class="inp num" id="f-exit" inputmode="decimal" value="${has('exit') ? t.exit : ''}" placeholder="1,09500" autocomplete="off"></label>
        </div>
        <div class="row2">
          <label class="fld"><span>Abriu em</span><input class="inp" id="f-open" type="date" value="${esc(t.openDate || '')}" aria-describedby="e-open"></label>
          <label class="fld"><span>Chegou a (R)</span><input class="inp num" id="f-mfe" inputmode="decimal" value="${has('mfe') ? t.mfe : ''}" placeholder="3" autocomplete="off" aria-describedby="e-mfe"></label>
        </div>
        <div class="f-err" id="e-open" hidden></div><div class="f-err" id="e-mfe" hidden></div>
        <label class="fld"><span>Risco usado no trade <small class="mut">(opcional)</small></span>
          <div class="inp-wrap"><input class="inp num" id="f-riskpct" inputmode="decimal" value="${has('riskPct') ? t.riskPct : ''}" placeholder="" autocomplete="off" aria-describedby="f-riskhint e-risk"><em>%</em></div>
          <div class="f-hint" id="f-riskhint"></div><div class="f-err" id="e-risk" hidden></div>
        </label>
        <div class="calc-box" id="f-rr" hidden></div>
        <p class="hint">“Chegou a” é o máximo de R a favor antes de fechar (use 0 se nunca ficou positivo). Mostra quanto ficou na mesa.</p>
      </div>
    </details>
    <details class="acc" ${openConf ? 'open' : ''}><summary><span>Confluências e erros</span><em id="s-conf"></em>${icon('chev')}</summary>
      <div class="acc-body">
        <div class="fld"><span>A favor do trade</span><div class="qchips pick" id="f-conf"></div></div>
        <div class="fld"><span>Erros e desvios</span><div class="qchips pick warn" id="f-tags"></div></div>
      </div>
    </details>
    <details class="acc" ${openPsy ? 'open' : ''}><summary><span>Psicologia e execução</span><em id="s-psy"></em>${icon('chev')}</summary>
      <div class="acc-body">
        <div class="fld"><span>Como você estava</span>
          <div class="moods" id="f-mood">${D.MOODS.map(m => `<button type="button" class="${t.mood === m.k ? 'on' : ''}" data-m="${m.k}" aria-pressed="${t.mood === m.k}"><i>${m.e}</i>${m.t}</button>`).join('')}</div></div>
        <div class="fld"><span>Execução do plano</span>
          <div class="seg seg3" id="f-exec">${D.EXECUTIONS.map((x, i) => `<button type="button" class="${['w', 'c', 'l'][i]} ${t.exec === x.k ? 'on' : ''}" data-e="${x.k}" aria-pressed="${t.exec === x.k}">${x.t}</button>`).join('')}</div>
        </div>
      </div>
    </details>
  </div>

  <div class="fld notes-fld">
    <div class="f-title"><span>Notas</span><button type="button" class="link sm-link" id="f-template">Inserir modelo</button></div>
    <textarea class="inp" id="f-notes" placeholder="O que você viu, por que entrou, como saiu, o que aprendeu">${esc(t.notes || '')}</textarea>
  </div>`;
}

/** Liga os campos. Devolve { read(), isDirty(), flushDraft(), markSaved(), dispose() }. */
export function bindForm(root, t = {}, { closing = false, draftMode = false, restoredDraft = false } = {}) {
  const q = s => root.querySelector(s);
  const qa = s => [...root.querySelectorAll(s)];
  let photos = (t.photos || []).map(p => ({ ...p }));
  // Em rascunho recuperado, essas fotos também são apagadas se o usuário descartar o rascunho.
  const added = new Set(restoredDraft ? photos.filter(p => !P.isBundled(p.id)).map(p => p.id) : []);
  const conf = new Set(Array.isArray(t.conf) ? t.conf : []), tags = new Set(Array.isArray(t.tags) ? t.tags : []);
  let level = D.levelOf(t);
  const weak = new Set(Array.isArray(t.lvlWeak) ? t.lvlWeak : []);
  let result = closing ? '' : (t.result || '');
  let dir = A.inferDir(t.dir, t.entry, t.stop), dirTouched = !!t.dir;
  let confTouched = false, mood = t.mood || '', exec = t.exec || '', saved = false, disposed = false;
  const wasOpen = t.result === 'OPEN';
  const r = q('#f-r'), num = id => parseNum(q(id).value);

  // ----- erros inline -----
  const clearErrors = () => {
    qa('.f-err').forEach(e => { e.hidden = true; e.textContent = ''; });
    qa('.inp.invalid').forEach(e => { e.classList.remove('invalid'); e.removeAttribute('aria-invalid'); });
  };
  const fail = (sel, errSel, msg, detailsSel) => {
    const inp = q(sel), err = q(errSel);
    if (detailsSel) { const d = q(detailsSel); if (d) d.open = true; }
    if (err) { err.textContent = msg; err.hidden = false; }
    if (inp) {
      inp.classList.add('invalid'); inp.setAttribute('aria-invalid', 'true');
      inp.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => inp.focus({ preventScroll: true }), 180);
    }
    toast(msg, 2800);
    return null;
  };

  // ----- estado visual dos grupos -----
  const press = (sel, pred) => qa(sel).forEach(b => { const on = pred(b); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  const paintDir = () => {
    press('#f-dir button', b => b.dataset.d === dir);
    const inferred = !dirTouched && dir && num('#f-entry') !== null && num('#f-stop') !== null;
    q('#f-dirhint').textContent = inferred ? '· inferida pelos preços' : '';
  };
  const paintLvl = () => press('#f-lvl button', b => +b.dataset.lv === level);
  const paintQuickR = () => {
    const vals = result === 'WIN' ? [0.5, 1, 1.5, 2, 3] : result === 'LOSS' ? [-1, -0.5, -1.5, -2] : result === 'BE' ? [0] : [];
    q('#f-rquick').innerHTML = vals.map(v => `<button type="button" class="${num('#f-r') === v ? 'on' : ''}" data-qr="${v}">${v === 0 ? '0R' : fmtR(v, 1)}</button>`).join('');
    qa('[data-qr]').forEach(b => b.onclick = () => { r.value = b.dataset.qr; refresh(); touch(); r.focus(); });
  };
  const paintRes = () => {
    press('#f-res button', b => b.dataset.r === result);
    const open = result === 'OPEN';
    q('#f-rbox').hidden = open; q('#f-openbox').hidden = !open;
    q('#f-datelbl').textContent = open ? 'Data de entrada' : (q('#f-open').value || wasOpen || closing ? 'Fechamento' : 'Data');
    paintQuickR();
  };
  const setResult = (next, user = true) => {
    result = next;
    if (user) {
      const v = num('#f-r');
      if (next === 'LOSS') r.value = v === null || v === 0 ? '-1' : String(-Math.abs(v));
      else if (next === 'WIN' && v !== null && v < 0) r.value = String(Math.abs(v));
      else if (next === 'BE') r.value = '0';
      else if (next === 'OPEN') {
        r.value = '';
        if (num('#f-entry') === null && num('#f-stop') === null) q('#d-prices').open = true;
      }
    }
    paintRes(); refresh();
  };

  // ----- risco por setup (independente de contas) -----
  const paintRisk = () => {
    const el = q('#f-rsug');
    const edit = txt => `<button type="button" class="link" data-act="risk-setup">${txt}</button>`;
    const base = D.baseRisk(), m = level ? D.setupRiskOf(level) : null, eff = level ? D.setupRiskPct(level) : null;
    el.innerHTML = !level
      ? `Risco normal: <b>${fp(base)}%</b> · ${edit('risco por setup')}`
      : eff !== null
        ? `Risco sugerido: <b>${fp(eff)}%</b> <span>(${fp(m)}% de ${fp(base)}%)</span> ${edit('editar')}`
        : `${D.setupName(level)} sem multiplicador · ${edit('definir')}`;
    q('#f-riskpct').placeholder = eff !== null ? String(eff).replace('.', ',') : '';
    const used = num('#f-riskpct'), hint = q('#f-riskhint');
    if (used !== null && eff !== null) {
      const over = used > eff * 1.1 + 1e-9;
      hint.innerHTML = over ? `<span class="neg">Acima do sugerido para o ${D.setupName(level)} (${fp(eff)}%).</span>` : `<span class="pos">Dentro do risco sugerido para o ${D.setupName(level)}.</span>`;
    } else hint.textContent = eff !== null ? `Vazio não entra na análise de risco. Sugerido: ${fp(eff)}%.` : '';
  };
  const onRiskSet = () => { if (root.isConnected) paintRisk(); };
  window.addEventListener('dt:risk', onRiskSet);

  // ----- essenciais -----
  const guessCat = () => {
    const a = q('#f-asset').value.trim().toUpperCase(), c = q('#f-cat'); if (!a || c.value.trim()) return;
    const n = {}; D.trades.forEach(x => { if (x.asset === a && x.category) n[x.category] = (n[x.category] || 0) + 1; });
    const best = Object.entries(n).sort((x, y) => y[1] - x[1])[0]; if (best) { c.value = best[0]; press('[data-fc]', b => b.dataset.fc === best[0]); }
  };
  const bindChipInput = (btnSel, inputSel, key) => {
    qa(btnSel).forEach(b => b.onclick = () => { q(inputSel).value = b.dataset[key]; press(btnSel, x => x === b); if (key === 'fa') guessCat(); touch(); });
    q(inputSel).addEventListener('input', () => press(btnSel, b => b.dataset[key].toUpperCase() === q(inputSel).value.trim().toUpperCase()));
  };
  bindChipInput('[data-fa]', '#f-asset', 'fa');
  bindChipInput('[data-fs]', '#f-strat', 'fs');
  bindChipInput('[data-fc]', '#f-cat', 'fc');
  q('#f-asset').addEventListener('change', guessCat);
  qa('#f-res button').forEach(b => b.onclick = () => { setResult(b.dataset.r); touch(); });
  qa('#f-dir button').forEach(b => b.onclick = () => {
    dirTouched = true; dir = dir === b.dataset.d ? '' : b.dataset.d; paintDir(); refresh(); touch();
  });
  qa('#f-lvl button').forEach(b => b.onclick = () => {
    level = level === +b.dataset.lv ? 0 : +b.dataset.lv; paintLvl(); paintRisk(); touch();
  });
  qa('#f-lweak button').forEach(b => b.onclick = () => {
    const k = b.dataset.lw; weak.has(k) ? weak.delete(k) : weak.add(k);
    b.classList.toggle('on', weak.has(k)); b.setAttribute('aria-pressed', String(weak.has(k)));
    level = D.levelFromWeak(weak.size); paintLvl(); paintRisk(); touch();
  });
  const bump = d => {
    if (result === 'OPEN') return;
    const next = Math.round(((num('#f-r') || 0) + d) * 100) / 100;
    r.value = String(next);
    setResult(next === 0 ? 'BE' : A.resultFromR(next), false);
    touch();
  };
  q('#f-minus').onclick = () => bump(-0.5);
  q('#f-plus').onclick = () => bump(0.5);
  r.addEventListener('input', () => {
    const v = num('#f-r');
    if (!result && v !== null && v !== 0) setResult(A.resultFromR(v), false);
    refresh();
  });
  r.addEventListener('change', () => {
    const v = num('#f-r');
    if (result && v !== null) r.value = String(A.normalizeResultR(result, v));
    refresh();
  });

  // ----- fotos -----
  const renderPhotos = () => {
    q('#f-photos').innerHTML = photos.map((p, i) => `<div class="ph" data-i="${i}">${P.imgTag(p, { thumb: true, alt: `${p.label || 'Foto'} ${i + 1}` })}
      <button type="button" class="ph-x" data-x="${i}" aria-label="Remover foto">${icon('x', 14)}</button>
      <button type="button" class="ph-l" data-l="${i}" title="Trocar legenda">${esc(p.label || 'Foto')}</button></div>`).join('')
      + `<button type="button" class="ph-add" id="ph-tile" aria-label="Adicionar foto">${icon('plus', 24)}<span>Foto</span></button>`;
    q('#f-phn').textContent = photos.length ? `${photos.length} ${photos.length === 1 ? 'foto' : 'fotos'}` : 'galeria, colar print ou link';
    P.hydrate(q('#f-photos'));
    q('#ph-tile').onclick = () => q('#ph-file').click();
    qa('#f-photos .ph img').forEach(im => im.onclick = () => openLightbox(photos, +im.closest('.ph').dataset.i));
    qa('[data-x]').forEach(b => b.onclick = () => {
      const [rm] = photos.splice(+b.dataset.x, 1);
      if (rm && added.has(rm.id)) { added.delete(rm.id); P.removePhoto(rm.id); }
      renderPhotos(); touch();
    });
    qa('[data-l]').forEach(b => b.onclick = () => { const p = photos[+b.dataset.l]; const L = D.PHOTO_LABELS; p.label = L[(L.indexOf(p.label) + 1) % L.length]; renderPhotos(); touch(); });
  };
  const nextLabel = () => D.PHOTO_LABELS[Math.min(photos.length, D.PHOTO_LABELS.length - 1)];
  const addRef = ref => {
    if (photos.some(p => p.id === ref.id)) return;
    const used = new Set(photos.map(p => p.label));
    const free = D.PHOTO_LABELS.find(l => !used.has(l)) || 'Extra';
    photos.push({ ...ref, label: ref.label || free || nextLabel() }); added.add(ref.id); renderPhotos(); touch();
  };
  const addFiles = async files => {
    if (!files.length) return;
    toast(files.length > 1 ? `Salvando ${files.length} fotos…` : 'Salvando foto…', 1500);
    for (const f of files) { try { addRef(await P.addBlob(f)); } catch { toast('Não consegui ler essa imagem'); } }
  };
  q('#ph-add').onclick = () => q('#ph-file').click();
  q('#ph-file').onchange = e => { const files = [...e.target.files]; e.target.value = ''; addFiles(files); };
  const onPaste = e => {
    if (!root.isConnected || saved) return;
    const items = [...(e.clipboardData?.items || [])].filter(i => i.type.startsWith('image/'));
    const files = items.map(i => i.getAsFile()).filter(Boolean);
    if (files.length) { e.preventDefault(); addFiles(files); }
  };
  document.addEventListener('paste', onPaste);
  q('#ph-link').onclick = () => {
    const body = openSheet(`<h2>Foto pelo link do TradingView</h2>
      <p class="hint" style="margin:-6px 0 14px">Cole o link do snapshot (tradingview.com/x/…) ou só o código. O print fica guardado no aparelho.</p>
      <input class="inp" id="tv-link" placeholder="https://www.tradingview.com/x/AbCdEf12/" inputmode="url" autocomplete="off">
      <button type="button" class="btn" id="tv-go" style="margin-top:12px">Baixar print</button>`);
    const go = body.querySelector('#tv-go'), inp = body.querySelector('#tv-link');
    const submit = async () => {
      if (go.disabled) return;
      go.disabled = true; go.textContent = 'Baixando…';
      try { addRef(await P.importTV(inp.value)); body.close(); toast('Foto adicionada ✓'); }
      catch (e) { go.disabled = false; go.textContent = 'Baixar print'; toast(String(e.message || e).slice(0, 90)); }
    };
    go.onclick = submit; inp.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
    setTimeout(() => inp.focus(), 60);
  };

  // ----- chips de confluência e erros -----
  const drawChips = () => {
    const mk = (id, list, set, kind) => {
      const all = [...list, ...[...set].filter(x => !list.includes(x))];
      q(id).innerHTML = all.map(x => `<button type="button" class="${set.has(x) ? 'on' : ''}" data-v="${esc(x)}" aria-pressed="${set.has(x)}">${esc(x)}</button>`).join('') + `<button type="button" class="add" data-new="${kind}">+ nova</button>`;
    };
    mk('#f-conf', confList(), conf, 'conf'); mk('#f-tags', tagList(), tags, 'tags');
    const bind = (id, set) => qa(id + ' [data-v]').forEach(b => b.onclick = () => {
      confTouched = true; set.has(b.dataset.v) ? set.delete(b.dataset.v) : set.add(b.dataset.v);
      b.classList.toggle('on', set.has(b.dataset.v)); b.setAttribute('aria-pressed', String(set.has(b.dataset.v)));
      refresh(); touch();
    });
    bind('#f-conf', conf); bind('#f-tags', tags);
    qa('[data-new]').forEach(b => b.onclick = () => {
      const kind = b.dataset.new;
      const body = openSheet(`<h2>${kind === 'conf' ? 'Nova confluência' : 'Novo erro ou desvio'}</h2><input class="inp" id="nw" placeholder="${kind === 'conf' ? 'Ex.: Sazonalidade' : 'Ex.: Operei sem dormir'}" autocomplete="off"><button type="button" class="btn" id="nw-go" style="margin-top:12px">Adicionar</button>`);
      const inp = body.querySelector('#nw');
      const add = () => {
        const v = inp.value.trim(); if (!v) return;
        const list = kind === 'conf' ? confList() : tagList();
        if (!list.includes(v)) setSetting(kind === 'conf' ? 'confList' : 'tagList', [...list, v]);
        (kind === 'conf' ? conf : tags).add(v); confTouched = true; body.close(); drawChips(); refresh(); touch();
      };
      body.querySelector('#nw-go').onclick = add;
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') add(); });
      setTimeout(() => inp.focus(), 60);
    });
  };
  drawChips();

  // ----- psicologia e execução -----
  qa('#f-mood button').forEach(b => b.onclick = () => {
    mood = mood === b.dataset.m ? '' : b.dataset.m;
    press('#f-mood button', x => x.dataset.m === mood); refresh(); touch();
  });
  qa('#f-exec button').forEach(b => b.onclick = () => {
    exec = exec === b.dataset.e ? '' : b.dataset.e;
    press('#f-exec button', x => x.dataset.e === exec); refresh(); touch();
  });
  q('#f-template').onclick = () => {
    const ta = q('#f-notes');
    if (ta.value.trim()) { toast('Apague ou edite a nota atual antes de inserir o modelo'); return; }
    ta.value = 'Contexto:\nMotivo da entrada:\nSaída:\nAprendizado:';
    refresh(); touch(); ta.focus();
  };

  // ----- leituras ao vivo -----
  function refresh() {
    const entry = num('#f-entry'), stop = num('#f-stop'), exitP = num('#f-exit'), target = num('#f-target');
    if (!dirTouched) { dir = A.inferDir('', entry, stop); paintDir(); }
    const calc = result === 'OPEN' ? null : A.calcR({ dir, entry, stop, exit: exitP });
    const rc = q('#f-rcalc');
    if (calc !== null) {
      rc.hidden = false; rc.innerHTML = `Pelos preços: <b class="${calc > 0 ? 'pos' : calc < 0 ? 'neg' : 'mut'}">${fmtR(calc)}</b> <button type="button" class="link" id="use-r">usar</button>`;
      q('#use-r').onclick = () => {
        r.value = String(Math.round(calc * 100) / 100);
        setResult(A.resultFromR(calc), false); touch();
      };
    } else rc.hidden = true;

    const rr = A.plannedRR({ dir, entry, stop, target });
    const rrEl = q('#f-rr');
    if (rr !== null) {
      const ratio = (Math.round(rr * 100) / 100).toString().replace('.', ',');
      rrEl.hidden = false;
      rrEl.innerHTML = `<span>Risco e retorno planejado</span><b class="${rr > 0 ? '' : 'neg'}">${rr > 0 ? `1 : ${ratio}` : 'Alvo do lado errado'}</b>`;
    } else rrEl.hidden = true;

    const rv = num('#f-r'), norm = result ? A.normalizeResultR(result, rv) : rv;
    const signEl = q('#f-rsign');
    if (result !== 'OPEN' && rv !== null && norm !== null && (rv !== norm || result === 'LOSS')) {
      signEl.hidden = false;
      signEl.innerHTML = `Será salvo como <b class="${norm > 0 ? 'pos' : norm < 0 ? 'neg' : 'mut'}">${fmtR(norm)}</b>${rv !== norm ? ' (sinal ajustado ao resultado)' : ''}`;
    } else signEl.hidden = true;

    const filled = ['#f-entry', '#f-stop', '#f-target', '#f-exit', '#f-mfe', '#f-riskpct'].filter(id => q(id).value.trim()).length + (q('#f-open').value ? 1 : 0);
    q('#s-prices').textContent = filled ? `${filled} preenchido${filled > 1 ? 's' : ''}` : '';
    q('#s-conf').textContent = conf.size || tags.size ? `${conf.size} a favor · ${tags.size} erro${tags.size === 1 ? '' : 's'}` : '';
    const ex = D.EXECUTIONS.find(x => x.k === exec);
    q('#s-psy').textContent = [(D.MOODS.find(m => m.k === mood) || {}).e, ex && ex.t].filter(Boolean).join(' · ');
    paintQuickRSelection();
    paintRiskHintOnly();
  }
  const paintQuickRSelection = () => qa('[data-qr]').forEach(b => b.classList.toggle('on', num('#f-r') === +b.dataset.qr));
  const paintRiskHintOnly = () => {
    const eff = level ? D.setupRiskPct(level) : null, used = num('#f-riskpct'), hint = q('#f-riskhint');
    if (used !== null && eff !== null) {
      hint.innerHTML = used > eff * 1.1 + 1e-9 ? `<span class="neg">Acima do sugerido (${fp(eff)}%).</span>` : `<span class="pos">Dentro do risco sugerido (${fp(eff)}%).</span>`;
    } else hint.textContent = eff !== null ? `Sugerido para ${D.setupName(level)}: ${fp(eff)}%.` : '';
  };

  // ----- rascunho / detecção de mudança -----
  const rawDraft = () => ({
    date: q('#f-date').value || todayISO(), asset: q('#f-asset').value.trim().toUpperCase(),
    result, r: result === 'OPEN' ? '' : q('#f-r').value.trim(), dir: dirTouched ? dir : (dir || ''),
    level: level || undefined, lvlWeak: [...weak],
    strategy: q('#f-strat').value.trim(), category: q('#f-cat').value.trim().toUpperCase(),
    entry: num('#f-entry') ?? undefined, stop: num('#f-stop') ?? undefined, target: num('#f-target') ?? undefined, exit: num('#f-exit') ?? undefined,
    openDate: q('#f-open').value || undefined, mfe: num('#f-mfe') ?? undefined, riskPct: num('#f-riskpct') ?? undefined,
    conf: [...conf], tags: [...tags], mood, exec, notes: q('#f-notes').value,
    photos: photos.map(p => ({ id: p.id, label: p.label, w: p.w, h: p.h })),
  });
  const snap = () => JSON.stringify(rawDraft());
  const baseline = restoredDraft ? '' : snap();
  const mounted = () => !saved && !disposed && !!q('#f-date');
  const isDirty = () => mounted() && snap() !== baseline;
  const saveDraftNow = () => {
    if (!draftMode || !mounted()) return;
    if (isDirty()) D.saveDraft({ ...rawDraft(), savedAt: Date.now() });
    else D.clearDraft();
  };
  const debouncedDraft = debounce(saveDraftNow, 350);
  function touch() { if (!disposed && !saved) debouncedDraft(); }

  ['#f-entry', '#f-stop', '#f-target', '#f-exit'].forEach(id => q(id).addEventListener('input', refresh));
  ['#f-mfe', '#f-riskpct', '#f-r'].forEach(id => q(id).addEventListener('input', () => { if (id !== '#f-r') refresh(); }));
  q('#f-open').addEventListener('change', () => { paintRes(); refresh(); });
  const onHide = () => { if (document.visibilityState === 'hidden') saveDraftNow(); };
  const detach = () => {
    if (disposed) return; disposed = true;
    debouncedDraft.cancel();
    document.removeEventListener('paste', onPaste);
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('dt:risk', onRiskSet);
    root.removeEventListener('input', touch);
    root.removeEventListener('change', touch);
  };
  if (draftMode) document.addEventListener('visibilitychange', onHide);
  root.addEventListener('input', touch);
  root.addEventListener('change', touch);

  paintDir(); paintLvl(); renderPhotos(); paintRes(); paintRisk(); refresh();

  return {
    isDirty,
    flushDraft: saveDraftNow,
    read() {
      clearErrors();
      const v = id => q(id).value.trim();
      const asset = v('#f-asset').toUpperCase(), date = v('#f-date') || todayISO();
      if (!asset) return fail('#f-asset', '#e-asset', 'Informe o ativo (ex.: EURUSD).');
      if (!validISO(date)) return fail('#f-date', '#e-asset', 'Confira a data do trade.');
      let res = result;
      if (!res && num('#f-r')) res = A.resultFromR(num('#f-r'));
      if (!res) return fail('#f-res button', '#e-res', 'Marque se está aberto, ganho, perda ou empate.');

      const entry = num('#f-entry'), stop = num('#f-stop'), openDate = v('#f-open');
      if (openDate && !validISO(openDate)) return fail('#f-open', '#e-open', 'Data de abertura inválida.', '#d-prices');
      if (entry !== null && stop !== null) {
        if (entry === stop) return fail('#f-stop', '#e-stop', 'Entrada e stop não podem ser iguais.', '#d-prices');
        if (dirTouched && ((dir === 'BUY' && stop > entry) || (dir === 'SELL' && stop < entry))) {
          return fail('#f-stop', '#e-stop', dir === 'BUY' ? 'Numa compra, o stop fica abaixo da entrada.' : 'Numa venda, o stop fica acima da entrada.', '#d-prices');
        }
      }
      const mfe = num('#f-mfe'), riskPct = num('#f-riskpct');
      if (mfe !== null && mfe < 0) return fail('#f-mfe', '#e-mfe', '“Chegou a” não pode ser negativo (use 0).', '#d-prices');
      if (riskPct !== null && (!(riskPct > 0) || riskPct > 100)) return fail('#f-riskpct', '#e-risk', 'O risco deve ficar entre 0 e 100%.', '#d-prices');

      let rOut = 0, openOut = openDate || undefined;
      if (res === 'OPEN') {
        openOut = openDate || date;
      } else {
        if (!openOut && wasOpen) openOut = t.openDate || t.date;
        if (openOut && openOut > date) return fail('#f-open', '#e-open', 'A abertura está depois do fechamento.', '#d-prices');
        if (res !== 'BE') {
          rOut = A.normalizeResultR(res, num('#f-r'));
          if (rOut === null || Math.abs(rOut) < 0.0001) {
            return fail('#f-r', '#e-r', `Informe quantos R ${res === 'WIN' ? 'ganhou' : 'perdeu'} (ou marque Empate).`);
          }
        }
      }
      const n = id => { const x = num(id); return x === null ? undefined : x; };
      return {
        date, asset, dir: A.inferDir(dir, entry, stop), result: res, r: rOut,
        strategy: v('#f-strat'), category: v('#f-cat').toUpperCase(), notes: v('#f-notes'),
        photos: photos.map(p => ({ id: p.id, label: p.label, w: p.w, h: p.h })),
        openDate: openOut, entry: n('#f-entry'), stop: n('#f-stop'), target: n('#f-target'),
        exit: res === 'OPEN' ? undefined : n('#f-exit'), mfe: n('#f-mfe'), riskPct: n('#f-riskpct'),
        conf: confTouched || conf.size || Array.isArray(t.conf) ? [...conf] : undefined,
        tags: confTouched || tags.size || Array.isArray(t.tags) ? [...tags] : undefined,
        level: level || undefined, lvlWeak: weak.size ? D.QUAL_ITEMS.map(c => c.k).filter(k => weak.has(k)) : undefined,
        mood: mood || undefined, exec: exec || undefined,
      };
    },
    markSaved() {
      saved = true;
      if (draftMode) D.clearDraft();
      added.forEach(id => P.pending.delete(id));
      detach();
      setTimeout(() => P.gc(D.usedPhotoIds()), 400);
    },
    /** discardPhotos=false ao apenas sair mantendo o rascunho salvo. */
    dispose({ discardPhotos = true } = {}) {
      const wasSaved = saved;
      detach();
      if (!wasSaved && discardPhotos) added.forEach(id => P.removePhoto(id));
      if (!wasSaved) added.forEach(id => P.pending.delete(id));
    },
  };
}
