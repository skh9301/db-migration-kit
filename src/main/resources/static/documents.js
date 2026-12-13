/* 산출물 정의서 화면 */
(function () {
  'use strict';
  const D = window.Docs;
  const $ = id => document.getElementById(id);
  const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const status = (el, msg, cls) => { el.textContent = msg; el.className = 'status' + (cls ? ' ' + cls : ''); };
  const PORT = { MARIADB: 3306, ORACLE: 1521, TIBERO: 8629, POSTGRES: 5432, MSSQL: 1433 };
  const DBL = { MARIADB: 'Database', ORACLE: '서비스명', TIBERO: 'DB 이름 (SID)', POSTGRES: 'Database', MSSQL: 'Database' };
  const HINT = { MARIADB: '스키마를 비우면 Database 이름을 써요.', ORACLE: '스키마를 비우면 접속 계정 이름을 써요. 다른 사람 테이블을 보려면 소유자(예: BANK)를 적으세요.', TIBERO: 'Tibero JDBC 드라이버 jar를 프로젝트의 drivers 폴더에 넣어야 해요. 스키마를 비우면 접속 계정 이름을 써요.', POSTGRES: '스키마를 비우면 public을 써요.', MSSQL: '스키마를 비우면 dbo를 써요. Windows 인증은 안 되고 SQL Server 계정으로 접속해요.' };

  let model = null;          // 가져온 스키마 (없으면 양식만)
  let conn = null;           // DB 접속 정보 (공통코드 불러오기에 씀)
  let target = 'pg';         // 이행 매핑 대상 DB
  const codeSel = {};

  // ---------------------------------------------------------------- 문서 정보
  const META_KEY = 'dbtool.docmeta';
  try { const s = JSON.parse(localStorage.getItem(META_KEY) || 'null'); if (s) for (const k of ['system', 'author', 'version']) if (s[k]) $('m_' + k).value = s[k]; } catch (e) { /* 저장소를 못 쓰면 비워둬요 */ }
  $('m_date').value = D.today();
  const meta = () => ({ system: $('m_system').value.trim(), author: $('m_author').value.trim(), version: $('m_version').value.trim() || '1.0', date: $('m_date').value || D.today() });
  for (const k of ['system', 'author', 'version']) $('m_' + k).addEventListener('change', () => { try { localStorage.setItem(META_KEY, JSON.stringify(meta())); } catch (e) { /* 무시 */ } });

  // ---------------------------------------------------------------- 가져오는 방법
  function setSrc(s) {
    for (const b of $('srcSeg').querySelectorAll('button')) b.setAttribute('aria-pressed', b.dataset.s === s);
    $('paneExcel').hidden = s !== 'excel'; $('paneDb').hidden = s !== 'db';
  }
  $('srcSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setSrc(b.dataset.s); });
  setSrc(D.isLocal ? 'db' : 'excel');

  // ---------------------------------------------------------------- 엑셀 정의서
  const sheetText = (X, wb) => wb.SheetNames.map(n => '#SHEET\t' + n + '\n' + X.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '', raw: false, blankrows: true })
    .map(r => r.map(c => String(c).replace(/[\t\r\n]+/g, ' ').trim()).join('\t')).join('\n')).join('\n');
  $('xfile').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    if (!/\.(xlsx|xls|xlsm|csv)$/i.test(f.name)) { status($('xStatus'), '엑셀 파일(.xlsx, .xls)만 넣을 수 있어요', 'err'); e.target.value = ''; return; }
    status($('xStatus'), '읽는 중…');
    try {
      const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
      const r = Engine.readDefinition(sheetText(XLSX, wb));
      if (!r.tables.length) { status($('xStatus'), r.error || '테이블을 못 찾았어요. 컬럼명·데이터타입 제목 줄이 있는지 확인하세요', 'err'); return; }
      model = D.fromExcel(r.tables, $('xdia').value, f.name);
      status($('xStatus'), `${f.name} · 테이블 ${r.tables.length}개를 읽었어요`, 'ok');
      loaded(); render();
    } catch (err) { status($('xStatus'), '파일을 못 읽었어요: ' + err.message, 'err'); }
    finally { e.target.value = ''; }
  });
  $('xdia').addEventListener('change', () => { if (model && model.source === 'excel') { model.dia = $('xdia').value; model.dbType = Object.keys(D.DIA).find(k => D.DIA[k] === model.dia); loaded(); render(); } });

  // ---------------------------------------------------------------- DB 접속
  let type = 'MARIADB';
  function setType(t, keepPort) {
    type = t;
    for (const b of $('typeSeg').querySelectorAll('button')) b.setAttribute('aria-pressed', b.dataset.t === t);
    if (!keepPort) $('port').value = PORT[t];
    $('dbLabel').textContent = DBL[t];
    $('typeHint').textContent = HINT[t];
  }
  try { const s = JSON.parse(localStorage.getItem('dbtool.conn') || 'null'); if (s) { type = s.type || type; for (const k of ['host', 'port', 'database', 'schema', 'user']) if (s[k] != null) $(k).value = s[k]; } } catch (e) { /* 무시 */ }
  setType(type, true);
  $('typeSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setType(b.dataset.t, false); });
  const info = () => ({ type, host: $('host').value.trim(), port: +$('port').value || null, database: $('database').value.trim(), schema: $('schema').value.trim(), user: $('user').value.trim(), password: $('password').value });
  async function api(path, body) {
    const r = await fetch('/api/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) { let j = {}; try { j = await r.json(); } catch (e) { /* 본문 없음 */ } throw new Error((j.message || ('HTTP ' + r.status)) + (j.hint ? ' — ' + j.hint : '')); }
    return r.json();
  }
  $('form').addEventListener('submit', e => { e.preventDefault(); $('dbBtn').click(); });
  $('password').addEventListener('keydown', e => { if (e.key === 'Enter') $('dbBtn').click(); });
  $('dbBtn').addEventListener('click', async () => {
    const c = info();
    if (!c.database) { status($('dbStatus'), DBL[type] + '을(를) 적어주세요', 'err'); $('database').focus(); return; }
    try { localStorage.setItem('dbtool.conn', JSON.stringify({ ...c, password: undefined })); } catch (e) { /* 무시 */ }
    $('dbBtn').disabled = true; status($('dbStatus'), '스키마 읽는 중… (객체가 많으면 조금 걸려요)');
    try {
      const j = await api('model', c);
      model = D.fromApi(j); conn = c;
      // DB 옮기기 실행 결과가 같은 원본이면 이행 검증 결과서에 넣어요
      try {
        const run = JSON.parse(localStorage.getItem('dbtool.lastRun') || 'null');
        const key = [c.type, c.host, c.database, c.schema || ''].join('|');
        if (run && run.srcKey === key) model.migration = run;
      } catch (e) { /* 무시 */ }
      const errs = Object.keys(model.errors);
      status($('dbStatus'), `불러왔어요 · ${j.db.product} ${j.db.version} · 스키마 ${j.db.schema}` + (errs.length ? ` · 못 읽은 항목 ${errs.length}개 (권한)` : ''), errs.length ? '' : 'ok');
      loaded(); render();
    } catch (e) { status($('dbStatus'), e.message, 'err'); }
    finally { $('dbBtn').disabled = false; }
  });

  // ---------------------------------------------------------------- 가져온 내용 요약
  function loaded() {
    const el = $('loaded');
    if (!model) { el.hidden = true; return; }
    const cols = model.tables.reduce((a, t) => a + t.columns.length, 0);
    const src = model.source === 'db' ? `DB (${D.DBNAME[model.dbType]} · ${model.schema})` : `엑셀 ${model.fileName} (${D.DBNAME[model.dia]})`;
    const errs = Object.entries(model.errors || {});
    el.innerHTML = `<span><b>가져온 스키마</b> ${esc(src)}</span><span>테이블 ${model.tables.length} · 컬럼 ${cols} · 인덱스 ${model.indexes.length} · 제약조건 ${model.constraints.length} · 시퀀스 ${model.sequences.length} · 뷰 ${model.views.length} · 프로그램 ${model.programs.length}</span>`
      + (model.migration ? `<span>· DB 옮기기 결과 반영 (${esc(new Date(model.migration.at).toLocaleString('ko-KR'))})</span>` : '')
      + (errs.length ? `<span class="status err" title="${esc(errs.map(e => e[0] + ': ' + e[1]).join('\n'))}">못 읽은 항목: ${esc(errs.map(e => e[0]).join(', '))} (마우스를 올리면 이유)</span>` : '')
      + '<button class="btn ghost sm" type="button" id="clearBtn">비우기</button>';
    el.hidden = false;
    $('clearBtn').addEventListener('click', () => { model = null; conn = null; loaded(); render(); status($('xStatus'), ''); });
  }

  // ---------------------------------------------------------------- 카드
  function codeExtra() {
    if (!model || model.source !== 'db' || !D.isLocal) return `<p class="hint" style="margin:0">DB에 접속해서 불러오면 공통코드 테이블과 컬럼을 골라 채울 수 있어요.</p>`;
    const guessT = model.tables.find(t => /(^|_)(CMM_?)?(CODE|CD)(_?(INFO|MST|DTL|DETAIL))?$/i.test(t.name)) || model.tables.find(t => /CODE|_CD/i.test(t.name));
    const tname = codeSel.table || (guessT && guessT.name) || '';
    const t = model.tables.find(x => x.name === tname);
    const cols = t ? t.columns.map(c => c.name) : [];
    const guess = re => (cols.find(c => re.test(c)) || '');
    const pick = (k, re) => codeSel[k] !== undefined && cols.includes(codeSel[k]) ? codeSel[k] : guess(re);
    const sel = { grp: pick('grp', /(GRP|GROUP|CLS|UP_?CD|CD_?ID|CODE_?ID)/i), grpNm: pick('grpNm', /(GRP|GROUP|CLS)_?(NM|NAME)/i), code: pick('code', /^(CD|CODE|DTL_?CD|COMM_?CD|.*_CD|.*_CODE)$/i), name: pick('name', /(CD|CODE)_?(NM|NAME)$|^(NM|NAME)$/i), ord: pick('ord', /(SORT|ORD|SEQ)/i), use: pick('use', /(USE_?(YN|AT|FLAG)|USE)/i) };
    if (sel.code === sel.grp) sel.code = cols.find(c => /(^|_)(CD|CODE)$/i.test(c) && c !== sel.grp) || sel.code;
    Object.assign(codeSel, { table: tname }, sel);
    const opt = v => `<option value="">(없음)</option>` + cols.map(c => `<option${c === v ? ' selected' : ''}>${esc(c)}</option>`).join('');
    return `<div class="extra">
      <label style="grid-column:1/-1">코드 테이블<select data-code="table">${model.tables.map(x => `<option${x.name === tname ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <label>코드그룹 컬럼<select data-code="grp">${opt(sel.grp)}</select></label>
      <label>코드그룹명 컬럼<select data-code="grpNm">${opt(sel.grpNm)}</select></label>
      <label>코드 컬럼<select data-code="code">${opt(sel.code)}</select></label>
      <label>코드명 컬럼<select data-code="name">${opt(sel.name)}</select></label>
      <label>정렬 컬럼<select data-code="ord">${opt(sel.ord)}</select></label>
      <label>사용여부 컬럼<select data-code="use">${opt(sel.use)}</select></label>
    </div><div class="acts"><button class="btn ghost sm" type="button" data-act="codes">코드 불러오기</button><span class="status" id="codeSt">${model.codes ? model.codes.length + '건 불러옴' : ''}</span></div>`;
  }
  function erdExtra() {
    const m = model || D.SAMPLE;
    const e = D.erdSvg(m);
    const note = !model ? '예시 ERD예요.' : e.rels ? (e.inferred ? `FK가 없어서 컬럼명이 같은 PK로 관계 ${e.rels}개를 추정했어요 (점선).` : `FK 관계 ${e.rels}개.`) : '관계를 찾지 못했어요. 테이블만 그려요.';
    return `<div class="erdbox">${e.svg}</div><p class="hint" style="margin:0">${esc(note)}</p>`;
  }
  function migExtra() {
    const from = model ? (model.dia || D.DIA[model.dbType]) : 'ora';
    return `<div class="extra"><label>AS-IS (원본)<input value="${esc(D.DBNAME[from])}" disabled></label>
      <label>TO-BE (대상)<select data-mig="target">${['ora', 'my', 'pg', 'ms'].map(k => `<option value="${k}"${k === target ? ' selected' : ''}>${esc(D.DBNAME[k])}</option>`).join('')}</select></label></div>`;
  }

  function render() {
    $('docs').innerHTML = D.DOCS.map(d => {
      const n = model ? d.fill(model) : 0;
      const badge = model ? (n ? `<span class="badge on">${n}건 채움</span>` : '<span class="badge">빈 양식</span>') : '<span class="badge">양식</span>';
      const extra = d.special === 'code' ? codeExtra() : d.special === 'erd' ? erdExtra() : d.special === 'mig' ? migExtra() : '';
      const erdBtn = d.special === 'erd' ? `<button class="btn ghost sm" type="button" data-act="svg" data-k="${d.k}">ERD 그림(SVG) 받기</button>` : '';
      return `<div class="doc"><h3>${esc(d.t)}${badge}</h3><p>${esc(d.d)}</p>${extra}
        <div class="acts"><button class="btn ghost sm" type="button" data-act="tpl" data-k="${d.k}">양식 받기</button>
        <button class="btn sm" type="button" data-act="fill" data-k="${d.k}"${model ? '' : ' disabled title="먼저 스키마를 가져오세요"'}>채워서 받기</button>${erdBtn}
        <span class="status" id="st_${d.k}" aria-live="polite"></span></div></div>`;
    }).join('');
    $('allBtn').textContent = model ? '전체 한 파일로 받기 (채워서)' : '전체 양식 한 파일로 받기';
    status($('allStatus'), model ? '정의서 12종을 시트별로 모아요.' : '스키마를 가져오기 전이라 예시가 들어간 양식이에요.');
  }

  async function download(keys, useModel, st) {
    const m = useModel ? model : D.SAMPLE;
    if (!m) return;
    try {
      const ctx = { meta: meta(), target };
      const { wb, docTitle } = await D.makeWorkbook(keys, m, ctx, $('m_cover').checked);
      const who = useModel ? (m.schema || (m.fileName || '').replace(/\.[^.]+$/, '') || '') : '양식';
      const fn = D.safeName(`${docTitle}_${who}_${ctx.meta.date}.xlsx`.replace(/__+/g, '_'));
      D.save(wb, fn);
      status(st, '받았어요 · ' + fn, 'ok');
    } catch (e) { console.error(e); status(st, '만들지 못했어요: ' + e.message, 'err'); }
  }

  $('docs').addEventListener('click', async e => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    const k = b.dataset.k, st = k ? $('st_' + k) : null;
    if (b.dataset.act === 'tpl') download([k], false, st);
    if (b.dataset.act === 'fill') download([k], true, st);
    if (b.dataset.act === 'svg') {
      const m = model || D.SAMPLE;
      D.blobSave(new Blob([D.erdSvg(m, { maxCols: 40 }).svg], { type: 'image/svg+xml' }), D.safeName(`ERD_${model ? (m.schema || (m.fileName || '').replace(/\.[^.]+$/, '')) : '예시'}_${D.today()}.svg`));
      status($('st_erd'), 'SVG를 받았어요. 브라우저로 열거나 PPT·한글·워드에 그림으로 넣을 수 있어요', 'ok');
    }
    if (b.dataset.act === 'codes') {
      const cs = $('codeSt');
      const cols = { grp: codeSel.grp, grpNm: codeSel.grpNm, code: codeSel.code, name: codeSel.name, ord: codeSel.ord, use: codeSel.use };
      if (!cols.code) { status(cs, '코드 컬럼을 골라주세요', 'err'); return; }
      b.disabled = true; status(cs, '불러오는 중…');
      try {
        model.codes = await api('codes', { conn, table: codeSel.table, columns: cols, limit: 20000 });
        render();
        status($('codeSt'), `${model.codes.length}건 불러왔어요`, 'ok');
      } catch (err) { status(cs, err.message, 'err'); b.disabled = false; }
    }
  });
  $('docs').addEventListener('change', e => {
    const s = e.target.closest('select'); if (!s) return;
    if (s.dataset.code) { if (s.dataset.code === 'table') { for (const k of Object.keys(codeSel)) delete codeSel[k]; codeSel.table = s.value; render(); } else codeSel[s.dataset.code] = s.value; }
    if (s.dataset.mig) target = s.value;
  });
  $('allBtn').addEventListener('click', () => download(D.DOCS.map(d => d.k), !!model, $('allStatus')));

  render();
})();
