/* 정의서 — 웹(설치 없음) 모드
 * 브라우저는 DB에 직접 붙을 수 없어서, 조회 쿼리를 복사해 평소 쓰는 DB 툴(DBeaver, SQL Developer, Tibero Studio …)에서 실행하고
 * 결과를 붙여넣거나 CSV/엑셀 파일로 넣으면 정의서 엑셀을 만들어요. 데이터는 브라우저 밖으로 나가지 않아요.
 */
(function () {
  const $ = id => document.getElementById(id);
  const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------------------------------------------------------------- 쿼리
  // 결과 컬럼 이름(별칭)은 두 DB가 같아요. 여러 줄 텍스트는 항상 마지막 컬럼이에요.
  const COLS = {
    table: ['TABLE_NAME', 'TABLE_COMMENT', 'COL_NO', 'COLUMN_NAME', 'COL_COMMENT', 'DATA_TYPE', 'LEN', 'SCALE', 'NULLABLE', 'PK', 'DEFAULT_VALUE'],
    index: ['TABLE_NAME', 'INDEX_NAME', 'UNIQ', 'COL', 'POS', 'DESCEND', 'INDEX_TYPE'],
    constraint: ['TABLE_NAME', 'CONS_NAME', 'CONS_TYPE', 'COL', 'R_TABLE', 'R_COL', 'DELETE_RULE', 'COND'],
    sequence: ['NAME', 'KIND', 'MIN_V', 'MAX_V', 'INC', 'CACHE_V', 'CYCLE_V', 'LAST_V'],
    view: ['VIEW_NAME', 'COMMENTS', 'TEXT'],
    program: ['NAME', 'OBJ_TYPE', 'TBL', 'EVENT', 'STATUS', 'CREATED', 'UPDATED', 'LINE_CNT'],
    source: ['NAME', 'OBJ_TYPE', 'LINE', 'TEXT'],
  };
  const Q = {
    ORA: {
      table: `SELECT c.TABLE_NAME, tc.COMMENTS AS TABLE_COMMENT, c.COLUMN_ID AS COL_NO, c.COLUMN_NAME, cc.COMMENTS AS COL_COMMENT, c.DATA_TYPE,
       CASE WHEN c.DATA_TYPE IN ('NUMBER','FLOAT') THEN TO_CHAR(c.DATA_PRECISION)
            WHEN c.DATA_TYPE LIKE '%CHAR%' THEN TO_CHAR(c.CHAR_LENGTH)
            WHEN c.DATA_TYPE = 'RAW' THEN TO_CHAR(c.DATA_LENGTH) END AS LEN,
       c.DATA_SCALE AS SCALE, c.NULLABLE,
       (SELECT MAX('Y') FROM USER_CONSTRAINTS k JOIN USER_CONS_COLUMNS kc ON kc.CONSTRAINT_NAME = k.CONSTRAINT_NAME
         WHERE k.TABLE_NAME = c.TABLE_NAME AND k.CONSTRAINT_TYPE = 'P' AND kc.COLUMN_NAME = c.COLUMN_NAME) AS PK,
       c.DATA_DEFAULT AS DEFAULT_VALUE
  FROM USER_TAB_COLUMNS c
  JOIN USER_TABLES t ON t.TABLE_NAME = c.TABLE_NAME
  LEFT JOIN USER_TAB_COMMENTS tc ON tc.TABLE_NAME = c.TABLE_NAME
  LEFT JOIN USER_COL_COMMENTS cc ON cc.TABLE_NAME = c.TABLE_NAME AND cc.COLUMN_NAME = c.COLUMN_NAME
 ORDER BY c.TABLE_NAME, c.COLUMN_ID`,
      index: `SELECT i.TABLE_NAME, i.INDEX_NAME, CASE WHEN i.UNIQUENESS = 'UNIQUE' THEN 'Y' END AS UNIQ,
       ic.COLUMN_NAME AS COL, ic.COLUMN_POSITION AS POS, ic.DESCEND, i.INDEX_TYPE
  FROM USER_INDEXES i JOIN USER_IND_COLUMNS ic ON ic.INDEX_NAME = i.INDEX_NAME
 WHERE i.INDEX_TYPE <> 'LOB'
 ORDER BY i.TABLE_NAME, i.INDEX_NAME, ic.COLUMN_POSITION`,
      constraint: `SELECT c.TABLE_NAME, c.CONSTRAINT_NAME AS CONS_NAME, c.CONSTRAINT_TYPE AS CONS_TYPE, cc.COLUMN_NAME AS COL,
       r.TABLE_NAME AS R_TABLE, rc.COLUMN_NAME AS R_COL, c.DELETE_RULE, c.SEARCH_CONDITION AS COND
  FROM USER_CONSTRAINTS c
  LEFT JOIN USER_CONS_COLUMNS cc ON cc.CONSTRAINT_NAME = c.CONSTRAINT_NAME
  LEFT JOIN USER_CONSTRAINTS r ON r.CONSTRAINT_NAME = c.R_CONSTRAINT_NAME
  LEFT JOIN USER_CONS_COLUMNS rc ON rc.CONSTRAINT_NAME = r.CONSTRAINT_NAME AND rc.POSITION = cc.POSITION
 WHERE c.CONSTRAINT_TYPE IN ('P','U','R','C') AND c.TABLE_NAME NOT LIKE 'BIN$%'
 ORDER BY c.TABLE_NAME, c.CONSTRAINT_TYPE, c.CONSTRAINT_NAME, cc.POSITION`,
      sequence: `SELECT SEQUENCE_NAME AS NAME, 'SEQUENCE' AS KIND, MIN_VALUE AS MIN_V, MAX_VALUE AS MAX_V, INCREMENT_BY AS INC,
       CACHE_SIZE AS CACHE_V, CYCLE_FLAG AS CYCLE_V, LAST_NUMBER AS LAST_V
  FROM USER_SEQUENCES ORDER BY SEQUENCE_NAME`,
      view: `SELECT v.VIEW_NAME, tc.COMMENTS, v.TEXT
  FROM USER_VIEWS v LEFT JOIN USER_TAB_COMMENTS tc ON tc.TABLE_NAME = v.VIEW_NAME
 ORDER BY v.VIEW_NAME`,
      program: `SELECT o.OBJECT_NAME AS NAME, o.OBJECT_TYPE AS OBJ_TYPE, t.TABLE_NAME AS TBL,
       t.TRIGGER_TYPE || ' ' || t.TRIGGERING_EVENT AS EVENT, o.STATUS,
       TO_CHAR(o.CREATED, 'YYYY-MM-DD HH24:MI') AS CREATED, TO_CHAR(o.LAST_DDL_TIME, 'YYYY-MM-DD HH24:MI') AS UPDATED,
       (SELECT COUNT(*) FROM USER_SOURCE s WHERE s.NAME = o.OBJECT_NAME AND s.TYPE = o.OBJECT_TYPE) AS LINE_CNT
  FROM USER_OBJECTS o
  LEFT JOIN USER_TRIGGERS t ON t.TRIGGER_NAME = o.OBJECT_NAME AND o.OBJECT_TYPE = 'TRIGGER'
 WHERE o.OBJECT_TYPE IN ('PROCEDURE','FUNCTION','PACKAGE','PACKAGE BODY','TRIGGER','TYPE','TYPE BODY')
 ORDER BY o.OBJECT_TYPE, o.OBJECT_NAME`,
      source: `SELECT NAME, TYPE AS OBJ_TYPE, LINE, RTRIM(TEXT, CHR(10) || CHR(13)) AS TEXT
  FROM USER_SOURCE ORDER BY NAME, TYPE, LINE`,
    },
    MY: {
      table: `SELECT c.TABLE_NAME, t.TABLE_COMMENT, c.ORDINAL_POSITION AS COL_NO, c.COLUMN_NAME, c.COLUMN_COMMENT AS COL_COMMENT, c.DATA_TYPE,
       CASE WHEN c.DATA_TYPE IN ('decimal','numeric') THEN c.NUMERIC_PRECISION ELSE c.CHARACTER_MAXIMUM_LENGTH END AS LEN,
       CASE WHEN c.DATA_TYPE IN ('decimal','numeric') THEN c.NUMERIC_SCALE END AS SCALE,
       c.IS_NULLABLE AS NULLABLE, CASE WHEN c.COLUMN_KEY = 'PRI' THEN 'Y' END AS PK,
       CONCAT_WS(' ', c.COLUMN_DEFAULT, NULLIF(c.EXTRA, '')) AS DEFAULT_VALUE
  FROM information_schema.COLUMNS c
  JOIN information_schema.TABLES t ON t.TABLE_SCHEMA = c.TABLE_SCHEMA AND t.TABLE_NAME = c.TABLE_NAME AND t.TABLE_TYPE = 'BASE TABLE'
 WHERE c.TABLE_SCHEMA = DATABASE()
 ORDER BY c.TABLE_NAME, c.ORDINAL_POSITION`,
      index: `SELECT TABLE_NAME, INDEX_NAME, CASE WHEN NON_UNIQUE = 0 THEN 'Y' END AS UNIQ, COLUMN_NAME AS COL,
       SEQ_IN_INDEX AS POS, CASE WHEN COLLATION = 'D' THEN 'DESC' END AS DESCEND, INDEX_TYPE
  FROM information_schema.STATISTICS
 WHERE TABLE_SCHEMA = DATABASE()
 ORDER BY TABLE_NAME, INDEX_NAME, SEQ_IN_INDEX`,
      constraint: `SELECT tc.TABLE_NAME, tc.CONSTRAINT_NAME AS CONS_NAME, tc.CONSTRAINT_TYPE AS CONS_TYPE, k.COLUMN_NAME AS COL,
       k.REFERENCED_TABLE_NAME AS R_TABLE, k.REFERENCED_COLUMN_NAME AS R_COL, rc.DELETE_RULE, ch.CHECK_CLAUSE AS COND
  FROM information_schema.TABLE_CONSTRAINTS tc
  LEFT JOIN information_schema.KEY_COLUMN_USAGE k
         ON k.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA AND k.TABLE_NAME = tc.TABLE_NAME AND k.CONSTRAINT_NAME = tc.CONSTRAINT_NAME
  LEFT JOIN information_schema.REFERENTIAL_CONSTRAINTS rc
         ON rc.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA AND rc.CONSTRAINT_NAME = tc.CONSTRAINT_NAME AND rc.TABLE_NAME = tc.TABLE_NAME
  LEFT JOIN information_schema.CHECK_CONSTRAINTS ch
         ON tc.CONSTRAINT_TYPE = 'CHECK' AND ch.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA AND ch.CONSTRAINT_NAME = tc.CONSTRAINT_NAME
 WHERE tc.CONSTRAINT_SCHEMA = DATABASE()
 ORDER BY tc.TABLE_NAME, FIELD(tc.CONSTRAINT_TYPE, 'PRIMARY KEY', 'UNIQUE', 'FOREIGN KEY', 'CHECK'), tc.CONSTRAINT_NAME, k.ORDINAL_POSITION`,
      sequence: `SELECT CONCAT(t.TABLE_NAME, '.', c.COLUMN_NAME) AS NAME, 'AUTO_INCREMENT' AS KIND, 1 AS MIN_V, NULL AS MAX_V, 1 AS INC,
       NULL AS CACHE_V, 'N' AS CYCLE_V, t.AUTO_INCREMENT AS LAST_V
  FROM information_schema.TABLES t
  JOIN information_schema.COLUMNS c ON c.TABLE_SCHEMA = t.TABLE_SCHEMA AND c.TABLE_NAME = t.TABLE_NAME
 WHERE t.TABLE_SCHEMA = DATABASE() AND c.EXTRA LIKE '%auto_increment%'
UNION ALL
SELECT TABLE_NAME, 'SEQUENCE', NULL, NULL, NULL, NULL, NULL, NULL
  FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'SEQUENCE'
ORDER BY 2, 1`,
      view: `SELECT TABLE_NAME AS VIEW_NAME, NULL AS COMMENTS, VIEW_DEFINITION AS TEXT
  FROM information_schema.VIEWS WHERE TABLE_SCHEMA = DATABASE() ORDER BY TABLE_NAME`,
      program: `SELECT ROUTINE_NAME AS NAME, ROUTINE_TYPE AS OBJ_TYPE, NULL AS TBL, NULL AS EVENT, NULL AS STATUS,
       DATE_FORMAT(CREATED, '%Y-%m-%d %H:%i') AS CREATED, DATE_FORMAT(LAST_ALTERED, '%Y-%m-%d %H:%i') AS UPDATED, NULL AS LINE_CNT
  FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = DATABASE()
UNION ALL
SELECT TRIGGER_NAME, 'TRIGGER', EVENT_OBJECT_TABLE, CONCAT(ACTION_TIMING, ' ', EVENT_MANIPULATION), NULL,
       DATE_FORMAT(CREATED, '%Y-%m-%d %H:%i'), NULL, NULL
  FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE()
ORDER BY 2, 1`,
      source: `SELECT ROUTINE_NAME AS NAME, ROUTINE_TYPE AS OBJ_TYPE, NULL AS LINE, ROUTINE_DEFINITION AS TEXT
  FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = DATABASE()
UNION ALL
SELECT TRIGGER_NAME, 'TRIGGER', NULL, ACTION_STATEMENT
  FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE()`,
    },
  };

  const DOCS = [
    { k: 'table', t: '테이블 정의서', d: '테이블 목록 시트 + 테이블마다 컬럼 시트' },
    { k: 'index', t: '인덱스 정의서', d: '테이블별 인덱스, 유일 여부, 컬럼 순서' },
    { k: 'constraint', t: '제약조건 정의서', d: 'PK · UNIQUE · FK(참조·삭제 규칙) · CHECK' },
    { k: 'sequence', t: '시퀀스 정의서', d: '시퀀스 값 설정. MariaDB는 AUTO_INCREMENT 포함' },
    { k: 'view', t: '뷰 정의서', d: '뷰 이름, 설명, SELECT 문' },
    { k: 'program', t: '프로그램 정의서', d: '프로시저·함수·패키지·트리거 목록', extra: 'source', extraT: '프로그램 소스 (선택)' },
  ];

  // ---------------------------------------------------------------- 결과 읽기
  /** 붙여넣은 결과(탭 구분) → 행 배열. 따옴표로 감싼 칸, 마지막 칸 안의 줄바꿈도 받아요. */
  function parseTsv(text, n) {
    text = String(text || '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
    if (!text.trim()) return [];
    const rows = [];
    let row = [], f = '', i = 0, q = false, atStart = true;
    while (i < text.length) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i += 2; continue; } q = false; i++; continue; }
        f += ch; i++; continue;
      }
      if (ch === '"' && atStart) { q = true; atStart = false; i++; continue; }
      if (ch === '\t') { row.push(f); f = ''; atStart = true; i++; continue; }
      if (ch === '\n') { row.push(f); rows.push(row); row = []; f = ''; atStart = true; i++; continue; }
      f += ch; atStart = false; i++;
    }
    row.push(f); rows.push(row);
    // 따옴표 없이 복사돼서 마지막 칸의 줄바꿈이 행을 쪼갠 경우 이어 붙여요
    if (!n || rows[0].length < n) return rows;
    const out = [];
    for (const r of rows) {
      const prev = out[out.length - 1];
      if (prev && prev.length >= n && r.length < n) { prev[prev.length - 1] += '\n' + r.join('\t'); continue; }
      if (prev && prev.length < n) {
        prev[prev.length - 1] += '\n' + r[0];
        prev.push(...r.slice(1));
        continue;
      }
      out.push(r);
    }
    return out;
  }

  /** 행 배열 → {컬럼:값} 목록. 첫 줄이 헤더면 이름으로, 아니면 순서대로 맞춰요. */
  function toObjects(rows, cols) {
    if (!rows.length) return [];
    const norm = s => String(s || '').trim().toUpperCase().replace(/^"|"$/g, '');
    const head = rows[0].map(norm);
    const hits = cols.filter(c => head.includes(c)).length;
    let idx, body;
    if (hits >= Math.min(2, cols.length)) { idx = cols.map(c => head.indexOf(c)); body = rows.slice(1); }
    else { idx = cols.map((_, i) => i); body = rows; }
    return body.filter(r => r.some(v => String(v).trim() !== '')).map(r => {
      const o = {};
      cols.forEach((c, i) => {
        let v = idx[i] >= 0 ? r[idx[i]] : '';
        v = v == null ? '' : String(v);
        if (/^\[?null\]?$|^\(null\)$/i.test(v.trim())) v = '';
        o[c] = c === 'TEXT' || c === 'COND' || c === 'DEFAULT_VALUE' ? v.replace(/\s+$/, '') : v.trim();
      });
      return o;
    });
  }

  // ---------------------------------------------------------------- 시트 만들기
  const groupJoin = (list, keyFn, make, add) => {
    const m = new Map();
    for (const r of list) { const k = keyFn(r); if (m.has(k)) add(m.get(k), r); else m.set(k, make(r)); }
    return [...m.values()];
  };
  const num = rows => rows.map((r, i) => [i + 1, ...r]);
  const yn = v => /^(Y|YES)$/i.test(v) ? 'Y' : /^(N|NO)$/i.test(v) ? 'N' : v;

  const BUILD = {
    table(data) {
      const tables = groupJoin(data, r => r.TABLE_NAME, r => ({ name: r.TABLE_NAME, comment: r.TABLE_COMMENT, cols: [r] }), (g, r) => g.cols.push(r));
      const sheets = [{
        name: '테이블목록', title: '테이블 목록',
        head: ['No', '테이블명', '테이블 설명', '컬럼 수', 'PK'], width: [6, 32, 36, 9, 40],
        rows: num(tables.map(t => [t.name, t.comment, t.cols.length, t.cols.filter(c => c.PK === 'Y').map(c => c.COLUMN_NAME).join(', ')])),
      }];
      const used = new Set(['테이블목록']);
      for (const t of tables) {
        let nm = t.name.replace(/[\\\/?*\[\]:]/g, '_').slice(0, 31), i = 2;
        while (used.has(nm.toUpperCase())) nm = t.name.slice(0, 28) + '~' + i++;
        used.add(nm.toUpperCase());
        sheets.push({
          name: nm, title: `${t.name}${t.comment ? '  ' + t.comment : ''}`,
          head: ['No', '컬럼ID', '컬럼한글명', '데이터타입', '길이', '소수', 'NULL', 'PK', '기본값'], width: [6, 28, 24, 16, 8, 6, 6, 5, 24],
          rows: t.cols.map((c, i) => [c.COL_NO || i + 1, c.COLUMN_NAME, c.COL_COMMENT, c.DATA_TYPE, c.LEN, c.SCALE, yn(c.NULLABLE), c.PK, c.DEFAULT_VALUE]),
        });
      }
      return sheets;
    },
    index(data) {
      const g = groupJoin(data, r => r.TABLE_NAME + '\u0001' + r.INDEX_NAME,
        r => [r.TABLE_NAME, r.INDEX_NAME, r.UNIQ, r.COL + (r.DESCEND === 'DESC' ? ' DESC' : ''), r.INDEX_TYPE, r.INDEX_NAME === 'PRIMARY' ? 'PK' : ''],
        (a, r) => { a[3] += ', ' + r.COL + (r.DESCEND === 'DESC' ? ' DESC' : ''); });
      return [{ name: '인덱스', title: '인덱스 정의서', head: ['No', '테이블', '인덱스명', '유일', '컬럼 (순서)', '종류', '비고'], width: [6, 28, 32, 7, 44, 12, 12], rows: num(g) }];
    },
    constraint(data) {
      const label = t => ({ P: 'PK', 'PRIMARY KEY': 'PK', U: 'UNIQUE', R: 'FK', 'FOREIGN KEY': 'FK', C: 'CHECK' }[t] || t);
      // 이름 없이 생긴 NOT NULL 체크는 테이블 정의서에 있어서 빼요
      const list = data.filter(r => !(label(r.CONS_TYPE) === 'CHECK' && /^SYS_C/i.test(r.CONS_NAME) && /IS NOT NULL\s*$/i.test(r.COND)));
      const g = groupJoin(list, r => r.TABLE_NAME + '\u0001' + r.CONS_NAME + '\u0001' + r.CONS_TYPE,
        r => [r.TABLE_NAME, r.CONS_NAME, label(r.CONS_TYPE), r.COL, r.R_TABLE, r.R_COL, label(r.CONS_TYPE) === 'FK' ? r.DELETE_RULE : '', label(r.CONS_TYPE) === 'CHECK' ? r.COND : ''],
        (a, r) => { if (r.COL) a[3] += (a[3] ? ', ' : '') + r.COL; if (r.R_COL) a[5] += (a[5] ? ', ' : '') + r.R_COL; });
      return [{ name: '제약조건', title: '제약조건 정의서', head: ['No', '테이블', '제약조건명', '종류', '컬럼', '참조 테이블', '참조 컬럼', '삭제 규칙', '조건'], width: [6, 26, 32, 8, 32, 26, 26, 12, 40], rows: num(g) }];
    },
    sequence(data) {
      return [{ name: '시퀀스', title: '시퀀스 정의서', head: ['No', '이름', '종류', '최소값', '최대값', '증가값', '캐시', '순환', '현재(다음)값'], width: [6, 32, 16, 12, 24, 8, 8, 6, 16],
        rows: num(data.map(r => [r.NAME, r.KIND, r.MIN_V, r.MAX_V, r.INC, r.CACHE_V, r.CYCLE_V, r.LAST_V])) }];
    },
    view(data) {
      return [{ name: '뷰', title: '뷰 정의서', head: ['No', '뷰 이름', '설명', 'SELECT 문'], width: [6, 30, 30, 100],
        rows: num(data.map(r => [r.VIEW_NAME, r.COMMENTS, clip(r.TEXT)])) }];
    },
    program(data, src) {
      const lines = {};
      const srcRows = [];
      for (const r of src || []) {
        const parts = r.LINE ? [r.TEXT] : String(r.TEXT || '').split('\n');
        parts.forEach((t, i) => srcRows.push([r.NAME, r.OBJ_TYPE, r.LINE || i + 1, t]));
        lines[r.NAME + '\u0001' + r.OBJ_TYPE] = (lines[r.NAME + '\u0001' + r.OBJ_TYPE] || 0) + parts.length;
      }
      const sheets = [{ name: '프로그램 목록', title: '프로그램 정의서', head: ['No', '이름', '종류', '대상 테이블', '이벤트', '상태', '생성', '최종 수정', '줄 수'], width: [6, 32, 14, 24, 28, 8, 18, 18, 7],
        rows: num(data.map(r => [r.NAME, r.OBJ_TYPE, r.TBL, r.EVENT, r.STATUS, r.CREATED, r.UPDATED, r.LINE_CNT || lines[r.NAME + '\u0001' + r.OBJ_TYPE] || ''])) }];
      if (srcRows.length) sheets.push({ name: '프로그램 소스', title: '프로그램 소스', head: ['이름', '종류', '줄', '소스'], width: [30, 14, 6, 110], rows: srcRows });
      return sheets;
    },
  };
  const clip = s => (s && s.length > 32000 ? s.slice(0, 32000) + '\n… (길어서 잘랐어요)' : s || '');

  // ---------------------------------------------------------------- 화면
  let dialect = 'ORA';
  const inputs = {}; // key → {rows, from}
  let xlsxP = null;
  const loadX = () => xlsxP || (xlsxP = window.XLSX ? Promise.resolve(window.XLSX) : new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = 'xlsx.full.min.js';
    s.onload = () => res(window.XLSX); s.onerror = () => { xlsxP = null; rej(new Error('엑셀 라이브러리를 못 불러왔어요')); };
    document.head.appendChild(s);
  }));

  function render() {
    const box = $('wDocs');
    box.innerHTML = DOCS.map(d => {
      const part = (k, t) => `
        <div class="wpart" data-k="${k}">
          <div class="wrow"><b>${esc(t)}</b>
            <button class="btn ghost sm" type="button" data-act="copy" data-k="${k}">쿼리 복사</button>
            <button class="btn ghost sm" type="button" data-act="show" data-k="${k}">쿼리 보기</button>
            <label class="btn ghost sm">파일로 넣기<input type="file" accept=".csv,.tsv,.txt,.xlsx,.xls" data-k="${k}" hidden></label>
            <span class="status" id="ws_${k}">${inputs[k] ? inputs[k].rows.length + '행 읽음' : ''}</span></div>
          <pre class="wsql" id="wq_${k}" hidden>${esc(Q[dialect][k])}</pre>
          <textarea class="wpaste" data-k="${k}" spellcheck="false" placeholder="DB 툴에서 실행한 결과를 헤더 포함으로 복사해서 여기에 붙여넣으세요 (Ctrl+V)"></textarea>
        </div>`;
      return `<div class="doc wdoc"><h3>${esc(d.t)}<span class="n" id="wn_${d.k}"></span></h3><p>${esc(d.d)}</p>
        ${part(d.k, '결과')}${d.extra ? part(d.extra, d.extraT) : ''}
        <button class="btn ghost" type="button" data-act="dl" data-k="${d.k}">엑셀 받기</button><span class="status" id="wd_${d.k}" aria-live="polite"></span></div>`;
    }).join('');
    for (const d of DOCS) count(d.k);
  }
  function count(k) {
    const el = $('wn_' + k); if (!el) return;
    el.textContent = inputs[k] ? inputs[k].rows.length + '행' : '';
  }
  function setInput(k, rows, from) {
    inputs[k] = { rows, from };
    const st = $('ws_' + k); if (st) { st.textContent = `${rows.length}행 읽음${from ? ' · ' + from : ''}`; st.className = 'status ok'; }
    const base = DOCS.find(d => d.k === k || d.extra === k); if (base) count(base.k);
  }

  async function readFile(k, file) {
    const st = $('ws_' + k);
    try {
      let rows;
      if (/\.(xlsx|xls)$/i.test(file.name)) {
        const X = await loadX();
        const wb = X.read(await file.arrayBuffer(), { type: 'array' });
        const aoa = X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
        rows = toObjects(aoa, COLS[k]);
      } else {
        let text = await file.text();
        const tab = text.split('\n', 1)[0].includes('\t');
        if (!tab) { const X = await loadX(); const wb = X.read(text, { type: 'string' }); rows = toObjects(X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' }), COLS[k]); }
        else rows = toObjects(parseTsv(text, COLS[k].length), COLS[k]);
      }
      setInput(k, rows, file.name);
    } catch (e) { st.textContent = '파일을 못 읽었어요: ' + e.message; st.className = 'status err'; }
  }

  function sheetsFor(k) {
    if (!inputs[k] || !inputs[k].rows.length) return null;
    return k === 'program' ? BUILD.program(inputs.program.rows, inputs.source && inputs.source.rows) : BUILD[k](inputs[k].rows);
  }
  async function download(keys, st) {
    let X;
    try { X = await loadX(); } catch (e) { st.textContent = e.message; st.className = 'status err'; return; }
    const wb = X.utils.book_new();
    const names = new Set();
    const missing = [];
    for (const k of keys) {
      const sheets = sheetsFor(k);
      if (!sheets) { missing.push(DOCS.find(d => d.k === k).t); continue; }
      for (const s of sheets) {
        let nm = s.name, i = 2; while (names.has(nm.toUpperCase())) nm = s.name.slice(0, 28) + '~' + i++;
        names.add(nm.toUpperCase());
        const aoa = [[s.title], [`생성 ${new Date().toLocaleString('ko-KR')} · ${s.rows.length}건`], [], s.head, ...s.rows];
        const ws = X.utils.aoa_to_sheet(aoa);
        ws['!cols'] = s.width.map(w => ({ wch: w }));
        ws['!autofilter'] = { ref: X.utils.encode_range({ s: { r: 3, c: 0 }, e: { r: 3 + Math.max(1, s.rows.length), c: s.head.length - 1 } }) };
        X.utils.book_append_sheet(wb, ws, nm);
      }
    }
    if (!wb.SheetNames.length) { st.textContent = '먼저 결과를 붙여넣거나 파일로 넣어주세요'; st.className = 'status err'; return; }
    const d = new Date(), p = v => String(v).padStart(2, '0');
    const title = keys.length > 1 ? 'DB 정의서 모음' : DOCS.find(x => x.k === keys[0]).t;
    const fn = `${title}_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.xlsx`;
    X.writeFile(wb, fn);
    st.textContent = '받았어요 · ' + fn + (missing.length ? ` (비어 있어서 뺀 것: ${missing.join(', ')})` : '');
    st.className = 'status ok';
  }

  function init() {
    $('wDialect').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      dialect = b.dataset.d;
      for (const x of $('wDialect').querySelectorAll('button')) x.setAttribute('aria-pressed', x === b);
      for (const k of Object.keys(Q[dialect])) { const pre = $('wq_' + k); if (pre) pre.textContent = Q[dialect][k]; }
    });
    const box = $('wDocs');
    box.addEventListener('click', async e => {
      const b = e.target.closest('button[data-act]'); if (!b) return;
      const k = b.dataset.k;
      if (b.dataset.act === 'show') { const pre = $('wq_' + k); pre.hidden = !pre.hidden; b.textContent = pre.hidden ? '쿼리 보기' : '쿼리 닫기'; }
      if (b.dataset.act === 'copy') {
        const st = $('ws_' + k);
        try { await navigator.clipboard.writeText(Q[dialect][k]); st.textContent = '쿼리를 복사했어요. DB 툴에서 실행하세요'; st.className = 'status ok'; }
        catch (_) { const pre = $('wq_' + k); pre.hidden = false; const r = document.createRange(); r.selectNodeContents(pre); const s = getSelection(); s.removeAllRanges(); s.addRange(r); st.textContent = '선택해뒀어요. Ctrl+C로 복사하세요'; st.className = 'status'; }
      }
      if (b.dataset.act === 'dl') download([k], $('wd_' + k));
    });
    box.addEventListener('input', e => {
      const t = e.target.closest('textarea.wpaste'); if (!t) return;
      const k = t.dataset.k;
      const rows = toObjects(parseTsv(t.value, COLS[k].length), COLS[k]);
      if (!t.value.trim()) { delete inputs[k]; $('ws_' + k).textContent = ''; const base = DOCS.find(d => d.k === k || d.extra === k); if (base) count(base.k); return; }
      setInput(k, rows, '붙여넣기');
    });
    box.addEventListener('change', e => {
      const f = e.target.closest('input[type=file]'); if (!f || !f.files[0]) return;
      readFile(f.dataset.k, f.files[0]); f.value = '';
    });
    $('wAll').addEventListener('click', () => download(DOCS.map(d => d.k).filter(k => inputs[k] && inputs[k].rows.length), $('wAllSt')));
    render();
  }

  window.DocsWeb = { init, parseTsv, toObjects, BUILD, COLS, Q };
})();
