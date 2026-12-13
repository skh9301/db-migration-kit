/* 산출물 정의서 — 양식(예시) 받기, 스키마로 채워서 받기
 * 스키마는 ① DB 직접 접속(프로그램에서만) ② 엑셀 테이블정의서 첨부 로 가져와요.
 * 엑셀은 브라우저 안에서 만들어요(xlsx-js-style). 어떤 데이터도 밖으로 보내지 않아요.
 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isLocal = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const DIA = { MARIADB: 'my', ORACLE: 'ora', TIBERO: 'ora', POSTGRES: 'pg', MSSQL: 'ms' };
  const DBNAME = { MARIADB: 'MariaDB / MySQL', ORACLE: 'Oracle', TIBERO: 'Tibero', POSTGRES: 'PostgreSQL', MSSQL: 'SQL Server', my: 'MariaDB / MySQL', ora: 'Oracle / Tibero', pg: 'PostgreSQL', ms: 'SQL Server' };
  const today = () => { const d = new Date(), p = v => String(v).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  const nz = v => (v == null ? '' : String(v));
  const fullType = c => {
    const t = nz(c.type);
    if (!c.len || /\(/.test(t)) return t;
    return `${t}(${c.len}${c.scale ? ',' + c.scale : ''})`;
  };
  const clip = s => { s = nz(s); return s.length > 32000 ? s.slice(0, 32000) + '\n… (길어서 잘랐어요)' : s; };

  // ================================================================ 예시(양식) 데이터
  const SAMPLE = {
    source: 'sample', dbType: 'ORACLE', schema: 'SHOP',
    tables: [
      { name: 'TB_CUST', comment: '고객', rows: 1520, sizeMb: 0.5, columns: [
        { no: 1, name: 'CUST_ID', comment: '고객ID', type: 'NUMBER', len: '10', scale: '', nullable: false, pk: true, pkSeq: 1, default: '', auto: false },
        { no: 2, name: 'CUST_NM', comment: '고객명', type: 'VARCHAR2', len: '100', scale: '', nullable: false, pk: false, default: '' },
        { no: 3, name: 'TEL_NO', comment: '전화번호', type: 'VARCHAR2', len: '20', scale: '', nullable: true, pk: false, default: '' },
        { no: 4, name: 'CUST_GRD_CD', comment: '고객등급코드', type: 'VARCHAR2', len: '2', scale: '', nullable: true, pk: false, default: "'01'" },
        { no: 5, name: 'USE_YN', comment: '사용여부', type: 'CHAR', len: '1', scale: '', nullable: false, pk: false, default: "'Y'" },
        { no: 6, name: 'REG_DTM', comment: '등록일시', type: 'DATE', len: '', scale: '', nullable: false, pk: false, default: 'SYSDATE' }] },
      { name: 'TB_ORDER', comment: '주문', rows: 8840, sizeMb: 2.1, columns: [
        { no: 1, name: 'ORDER_NO', comment: '주문번호', type: 'VARCHAR2', len: '20', scale: '', nullable: false, pk: true, pkSeq: 1, default: '' },
        { no: 2, name: 'CUST_ID', comment: '고객ID', type: 'NUMBER', len: '10', scale: '', nullable: false, pk: false, default: '' },
        { no: 3, name: 'ORDER_AMT', comment: '주문금액', type: 'NUMBER', len: '15', scale: '2', nullable: false, pk: false, default: '0' },
        { no: 4, name: 'ORDER_STAT_CD', comment: '주문상태코드', type: 'VARCHAR2', len: '2', scale: '', nullable: false, pk: false, default: "'10'" },
        { no: 5, name: 'ORDER_DT', comment: '주문일자', type: 'VARCHAR2', len: '8', scale: '', nullable: false, pk: false, default: '' }] },
      { name: 'TB_ORDER_ITEM', comment: '주문상품', rows: 21033, sizeMb: 4.8, columns: [
        { no: 1, name: 'ORDER_NO', comment: '주문번호', type: 'VARCHAR2', len: '20', scale: '', nullable: false, pk: true, pkSeq: 1, default: '' },
        { no: 2, name: 'ITEM_SEQ', comment: '상품순번', type: 'NUMBER', len: '5', scale: '', nullable: false, pk: true, pkSeq: 2, default: '' },
        { no: 3, name: 'ITEM_NM', comment: '상품명', type: 'VARCHAR2', len: '200', scale: '', nullable: false, pk: false, default: '' },
        { no: 4, name: 'ORDER_QTY', comment: '주문수량', type: 'NUMBER', len: '7', scale: '', nullable: false, pk: false, default: '1' }] },
      { name: 'CM_CODE', comment: '공통코드', rows: 42, sizeMb: 0.1, columns: [
        { no: 1, name: 'CD_GRP_ID', comment: '코드그룹ID', type: 'VARCHAR2', len: '20', scale: '', nullable: false, pk: true, pkSeq: 1, default: '' },
        { no: 2, name: 'CD', comment: '코드', type: 'VARCHAR2', len: '20', scale: '', nullable: false, pk: true, pkSeq: 2, default: '' },
        { no: 3, name: 'CD_NM', comment: '코드명', type: 'VARCHAR2', len: '100', scale: '', nullable: false, pk: false, default: '' },
        { no: 4, name: 'SORT_ORD', comment: '정렬순서', type: 'NUMBER', len: '3', scale: '', nullable: true, pk: false, default: '' },
        { no: 5, name: 'USE_YN', comment: '사용여부', type: 'CHAR', len: '1', scale: '', nullable: false, pk: false, default: "'Y'" }] }],
    indexes: [
      { table: 'TB_CUST', name: 'PK_TB_CUST', unique: 'Y', pk: 'Y', columns: 'CUST_ID', type: 'NORMAL' },
      { table: 'TB_CUST', name: 'IX_TB_CUST_01', unique: '', pk: '', columns: 'CUST_NM', type: 'NORMAL' },
      { table: 'TB_ORDER', name: 'PK_TB_ORDER', unique: 'Y', pk: 'Y', columns: 'ORDER_NO', type: 'NORMAL' },
      { table: 'TB_ORDER', name: 'IX_TB_ORDER_01', unique: '', pk: '', columns: 'CUST_ID, ORDER_DT DESC', type: 'NORMAL' },
      { table: 'TB_ORDER_ITEM', name: 'PK_TB_ORDER_ITEM', unique: 'Y', pk: 'Y', columns: 'ORDER_NO, ITEM_SEQ', type: 'NORMAL' }],
    constraints: [
      { table: 'TB_CUST', name: 'PK_TB_CUST', type: 'PK', columns: 'CUST_ID' },
      { table: 'TB_CUST', name: 'CK_TB_CUST_USE_YN', type: 'CHECK', columns: 'USE_YN', cond: "USE_YN IN ('Y','N')" },
      { table: 'TB_ORDER', name: 'PK_TB_ORDER', type: 'PK', columns: 'ORDER_NO' },
      { table: 'TB_ORDER', name: 'FK_TB_ORDER_CUST', type: 'FK', columns: 'CUST_ID', rTable: 'TB_CUST', rColumns: 'CUST_ID', deleteRule: 'NO ACTION' },
      { table: 'TB_ORDER_ITEM', name: 'PK_TB_ORDER_ITEM', type: 'PK', columns: 'ORDER_NO, ITEM_SEQ' },
      { table: 'TB_ORDER_ITEM', name: 'FK_TB_ORDER_ITEM_ORDER', type: 'FK', columns: 'ORDER_NO', rTable: 'TB_ORDER', rColumns: 'ORDER_NO', deleteRule: 'CASCADE' }],
    sequences: [
      { name: 'SEQ_CUST_ID', kind: 'SEQUENCE', owner: 'TB_CUST.CUST_ID', start: '1', inc: '1', min: '1', max: '9999999999', cache: '20', cycle: 'N', last: '1541' },
      { name: 'SEQ_ORDER_NO', kind: 'SEQUENCE', owner: 'TB_ORDER.ORDER_NO', start: '1', inc: '1', min: '1', max: '99999999', cache: '20', cycle: 'Y', last: '8861' }],
    views: [{ name: 'V_ORDER_SUM', comment: '고객별 주문 합계', text: 'SELECT C.CUST_ID, C.CUST_NM, COUNT(*) AS ORDER_CNT, SUM(O.ORDER_AMT) AS ORDER_AMT\n  FROM TB_CUST C\n  JOIN TB_ORDER O ON O.CUST_ID = C.CUST_ID\n GROUP BY C.CUST_ID, C.CUST_NM' }],
    programs: [
      { name: 'SP_ORDER_CLOSE', type: 'PROCEDURE', params: 'IN P_ORDER_DT VARCHAR2, OUT P_CNT NUMBER', status: 'VALID', lines: 6, created: '2026-01-05 10:20', updated: '2026-03-02 14:11', comment: '일자별 주문 마감' },
      { name: 'FN_CUST_NM', type: 'FUNCTION', params: 'IN P_CUST_ID NUMBER', returns: 'VARCHAR2', status: 'VALID', lines: 7, created: '2026-01-05 10:21', updated: '2026-01-05 10:21', comment: '고객명 조회' },
      { name: 'TRG_TB_CUST_BI', type: 'TRIGGER', table: 'TB_CUST', event: 'BEFORE EACH ROW INSERT', status: 'VALID', lines: 4, created: '2026-01-05 10:22', updated: '2026-01-05 10:22' }],
    sources: [],
    codes: [
      { grp: 'CUST_GRD_CD', grpNm: '고객등급', code: '01', name: '일반', ord: '1', use: 'Y' },
      { grp: 'CUST_GRD_CD', grpNm: '고객등급', code: '02', name: 'VIP', ord: '2', use: 'Y' },
      { grp: 'ORDER_STAT_CD', grpNm: '주문상태', code: '10', name: '주문접수', ord: '1', use: 'Y' },
      { grp: 'ORDER_STAT_CD', grpNm: '주문상태', code: '20', name: '배송중', ord: '2', use: 'Y' },
      { grp: 'ORDER_STAT_CD', grpNm: '주문상태', code: '90', name: '주문취소', ord: '9', use: 'Y' }],
    migration: null,
  };
  (function () {
    const src = {
      SP_ORDER_CLOSE: 'CREATE OR REPLACE PROCEDURE SP_ORDER_CLOSE(P_ORDER_DT IN VARCHAR2, P_CNT OUT NUMBER) IS\nBEGIN\n  UPDATE TB_ORDER SET ORDER_STAT_CD = \'30\' WHERE ORDER_DT = P_ORDER_DT;\n  P_CNT := SQL%ROWCOUNT;\n  COMMIT;\nEND;',
      FN_CUST_NM: 'CREATE OR REPLACE FUNCTION FN_CUST_NM(P_CUST_ID IN NUMBER) RETURN VARCHAR2 IS\n  V_NM VARCHAR2(100);\nBEGIN\n  SELECT CUST_NM INTO V_NM FROM TB_CUST WHERE CUST_ID = P_CUST_ID;\n  RETURN V_NM;\nEXCEPTION WHEN NO_DATA_FOUND THEN RETURN NULL;\nEND;',
      TRG_TB_CUST_BI: 'CREATE OR REPLACE TRIGGER TRG_TB_CUST_BI BEFORE INSERT ON TB_CUST FOR EACH ROW\nBEGIN\n  :NEW.REG_DTM := SYSDATE;\nEND;',
    };
    for (const p of SAMPLE.programs) src[p.name].split('\n').forEach((t, i) => SAMPLE.sources.push({ name: p.name, type: p.type, line: i + 1, text: t }));
  })();

  // ================================================================ 모델 도우미
  function fromApi(j) {
    return {
      source: 'db', dbType: j.dbType, schema: j.db.schema, product: `${j.db.product} ${j.db.version}`,
      tables: j.tables.map(d => ({
        name: d.table.name, comment: nz(d.table.comment), rows: d.table.rows, sizeMb: d.table.sizeMb,
        columns: d.columns.map(c => ({ no: c.no, name: c.name, comment: nz(c.comment), type: c.dataType, len: nz(c.length), scale: nz(c.scale), nullable: c.nullable, pk: c.pk, pkSeq: c.pkSeq, default: nz(c.defaultValue), auto: c.autoIncrement })),
      })),
      indexes: j.indexes || [], constraints: j.constraints || [], sequences: j.sequences || [], views: j.views || [],
      programs: j.programs || [], sources: j.sources || [], errors: j.errors || {}, codes: null, migration: null,
    };
  }
  function fromExcel(tables, dia, fileName) {
    const m = { source: 'excel', fileName, dbType: Object.keys(DIA).find(k => DIA[k] === dia) || 'ORACLE', dia, schema: '', tables, indexes: [], constraints: [], sequences: [], views: [], programs: [], sources: [], errors: {}, codes: null, migration: null };
    // 정의서에서 알 수 있는 것: PK 제약조건·인덱스, 자동증가 컬럼
    for (const t of tables) {
      const pk = t.columns.filter(c => c.pk).sort((a, b) => (a.pkSeq || 0) - (b.pkSeq || 0)).map(c => c.name);
      if (pk.length) {
        m.constraints.push({ table: t.name, name: 'PK_' + t.name, type: 'PK', columns: pk.join(', '), note: '정의서 PK' });
        m.indexes.push({ table: t.name, name: 'PK_' + t.name, unique: 'Y', pk: 'Y', columns: pk.join(', '), type: '', note: '정의서 PK' });
      }
      for (const c of t.columns) if (c.auto) m.sequences.push({ name: t.name + '.' + c.name, kind: '자동증가', owner: t.name + '.' + c.name, start: '1', inc: '1' });
    }
    return m;
  }
  const dialectOf = m => m.dia || DIA[m.dbType] || 'ora';
  const tcomment = (m, name) => { const t = m.tables.find(x => x.name.toUpperCase() === nz(name).toUpperCase()); return t ? t.comment : ''; };

  /** FK 관계 + (FK가 없으면) 컬럼 이름으로 추정한 관계 */
  function relations(m, inferWhenNoFk = true) {
    const rels = m.constraints.filter(c => c.type === 'FK' && c.rTable).map(c => ({ parent: c.rTable, pcols: nz(c.rColumns), child: c.table, ccols: nz(c.columns), name: c.name, basis: 'FK' }));
    if (rels.length || !inferWhenNoFk) return rels;
    const pkOf = new Map();
    for (const t of m.tables) { const pk = t.columns.filter(c => c.pk); if (pk.length === 1) pkOf.set(pk[0].name.toUpperCase(), t.name); }
    const out = [];
    for (const t of m.tables) for (const c of t.columns) {
      const p = pkOf.get(c.name.toUpperCase());
      if (!p || p === t.name) continue;
      const pkCols = t.columns.filter(x => x.pk);
      if (c.pk && pkCols.length === 1) continue; // 1:1 같은 이름 PK는 건너뛰어요
      out.push({ parent: p, pcols: c.name, child: t.name, ccols: c.name, name: '', basis: '추정 (컬럼명 일치)' });
    }
    return out;
  }

  // ================================================================ 용어·도메인
  const WORDS = { NM: '명', NAME: '명', CD: '코드', CODE: '코드', DT: '일자', DATE: '일자', DTM: '일시', DTTM: '일시', TM: '시각', YN: '여부', NO: '번호', NUM: '번호', AMT: '금액', CNT: '건수', SEQ: '순번', ID: 'ID', QTY: '수량', RT: '율', RATE: '율', TP: '유형', TYPE: '유형', ST: '상태', STAT: '상태', STS: '상태', DESC: '설명', CN: '내용', CONT: '내용', ADDR: '주소', TEL: '전화', EMAIL: '이메일', REG: '등록', RGST: '등록', MOD: '수정', UPD: '수정', CHG: '변경', DEL: '삭제', USE: '사용', CRT: '생성', ORD: '순서', SORT: '정렬', GRP: '그룹', CUST: '고객', USR: '사용자', USER: '사용자', PRC: '가격', PRICE: '가격', ITEM: '상품', PROD: '상품', ORDER: '주문', DEPT: '부서', EMP: '직원', ACNT: '계좌', ACCT: '계좌', BAL: '잔액', FEE: '수수료', MEMO: '메모', RMK: '비고', URL: 'URL', IP: 'IP', PW: '비밀번호', PWD: '비밀번호', FILE: '파일', SZ: '크기', SIZE: '크기', LVL: '레벨', VAL: '값', BGN: '시작', STRT: '시작', END: '종료', YMD: '일자', YM: '년월', YR: '연도', TOT: '합계', SUM: '합계', AVG: '평균', MAX: '최대', MIN: '최소' };
  const splitName = n => nz(n).replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase().split(/[_\s]+/).filter(Boolean);
  /** 컬럼명 토큰 ↔ 한글 설명을 맞춰서 단어 후보를 뽑아요 */
  function alignWords(name, comment) {
    const toks = splitName(name), cm = nz(comment).trim();
    if (!toks.length || !cm || /[A-Za-z]{3,}/.test(cm.replace(/ID|URL|IP/g, ''))) return toks.map(t => [t, WORDS[t] || '']);
    const parts = cm.split(/\s+/);
    if (parts.length === toks.length) return toks.map((t, i) => [t, parts[i]]);
    if (toks.length === 1) return [[toks[0], cm]];
    // 사전 단어를 뒤·앞에서 떼어내고 남은 글자를 남은 토큰에 줘요 (CUST_GRD_CD 고객등급코드 → 고객 / 등급 / 코드)
    const res = new Array(toks.length).fill('');
    let rest = cm.replace(/\s+/g, ''), i = toks.length - 1, j = 0;
    while (i > j) { const w = WORDS[toks[i]]; if (w && rest.endsWith(w) && rest.length > w.length) { res[i] = w; rest = rest.slice(0, -w.length); i--; } else break; }
    while (j < i) { const w = WORDS[toks[j]]; if (w && rest.startsWith(w) && rest.length > w.length) { res[j] = w; rest = rest.slice(w.length); j++; } else break; }
    if (i === j) res[i] = rest;
    else for (let k = j; k <= i; k++) res[k] = WORDS[toks[k]] || '';
    return toks.map((t, k) => [t, res[k]]);
  }
  function glossary(m) {
    const words = new Map(), terms = new Map(), domains = new Map();
    for (const t of m.tables) for (const c of t.columns) {
      for (const [tok, kor] of alignWords(c.name, c.comment)) {
        if (!words.has(tok)) words.set(tok, { tok, kor: new Map(), n: 0, ex: [] });
        const w = words.get(tok); w.n++; if (kor) w.kor.set(kor, (w.kor.get(kor) || 0) + 1); if (w.ex.length < 3 && !w.ex.includes(c.name)) w.ex.push(c.name);
      }
      const key = c.name.toUpperCase();
      if (!terms.has(key)) terms.set(key, { name: c.name, kor: new Map(), tables: new Set(), types: new Map() });
      const tm = terms.get(key); if (c.comment) tm.kor.set(c.comment, (tm.kor.get(c.comment) || 0) + 1); tm.tables.add(t.name); const ft = fullType(c); tm.types.set(ft, (tm.types.get(ft) || 0) + 1);
      const toks = splitName(c.name), last = toks[toks.length - 1] || '';
      const cls = WORDS[last] || (alignWords(c.name, c.comment).slice(-1)[0] || [])[1] || last;
      const dk = cls + '\u0001' + nz(c.type).toUpperCase() + '\u0001' + nz(c.len) + '\u0001' + nz(c.scale);
      if (!domains.has(dk)) domains.set(dk, { cls, type: nz(c.type).toUpperCase(), len: nz(c.len), scale: nz(c.scale), n: 0, ex: [] });
      const d = domains.get(dk); d.n++; if (d.ex.length < 3) d.ex.push(t.name + '.' + c.name);
    }
    const top = mp => [...mp.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]);
    const wordRows = [...words.values()].sort((a, b) => a.tok.localeCompare(b.tok)).map(w => { const k = top(w.kor); return [w.tok, k[0] || '', '', k.length > 1 ? '다른 표기: ' + k.slice(1, 4).join(', ') : (k.length ? '' : '한글명 확인 필요'), w.n, w.ex.join(', ')]; });
    const termRows = [...terms.values()].sort((a, b) => a.name.localeCompare(b.name)).map(t => { const k = top(t.kor), ty = top(t.types); return [k[0] || '', t.name, ty[0] || '', t.tables.size, [...t.tables].slice(0, 3).join(', '), (k.length > 1 ? '한글명 다름: ' + k.slice(1, 3).join(', ') + ' ' : '') + (ty.length > 1 ? '타입 다름: ' + ty.slice(1, 3).join(', ') : '')]; });
    const domRows = [...domains.values()].sort((a, b) => a.cls.localeCompare(b.cls) || b.n - a.n).map(d => [d.cls, d.cls + ' ' + d.type + (d.len ? '(' + d.len + (d.scale ? ',' + d.scale : '') + ')' : ''), d.type, d.len, d.scale, d.n, d.ex.join(', ')]);
    return { wordRows, termRows, domRows };
  }

  // ================================================================ 정의서 목록
  // 각 build 는 시트 배열을 돌려줘요: {name, title, head, widths, rows, wrap:[열], pre:[[라벨,값]], note}
  const DOCS = [
    { k: 'tableList', t: '테이블 목록 (엔티티 목록)', d: '테이블명, 한글명, 컬럼 수, PK, 건수, 용량', fill: m => m.tables.length,
      build: m => [{ name: '테이블목록', title: '테이블 목록', head: ['No', '테이블명', '테이블 한글명', '컬럼 수', 'PK', '건수', '용량(MB)', '비고'], widths: [6, 30, 30, 9, 34, 12, 11, 24],
        rows: m.tables.map((t, i) => [i + 1, t.name, t.comment, t.columns.length, t.columns.filter(c => c.pk).sort((a, b) => (a.pkSeq || 0) - (b.pkSeq || 0)).map(c => c.name).join(', '), t.rows ?? '', t.sizeMb ?? '', '']) }] },
    { k: 'tableDef', t: '테이블 정의서', d: '테이블마다 시트 하나: 컬럼, 타입, 길이, NULL, PK, FK, 기본값, 설명. 변환기에 다시 넣을 수 있는 양식이에요', fill: m => m.tables.length,
      build: m => {
        const fk = new Map();
        for (const c of m.constraints) if (c.type === 'FK') nz(c.columns).split(/,\s*/).forEach((col, i) => fk.set(c.table + '.' + col, `${c.rTable}.${nz(c.rColumns).split(/,\s*/)[i] || ''}`));
        const used = new Set();
        return m.tables.map(t => {
          let nm = t.name.replace(/[\\/?*[\]:]/g, '_').slice(0, 31), i = 2;
          while (used.has(nm.toUpperCase())) nm = t.name.slice(0, 27) + '~' + i++;
          used.add(nm.toUpperCase());
          return { name: nm, title: '테이블 정의서', pre: [['테이블명', t.name], ['테이블 한글명', t.comment], ['건수 / 용량', (t.rows ?? '-') + ' 건 / ' + (t.sizeMb ?? '-') + ' MB'], ['설명', '']],
            head: ['No', '컬럼명', '컬럼 한글명', '데이터타입', '길이', '소수', 'NULL', 'PK', 'FK (참조)', '기본값', '설명'], widths: [6, 28, 24, 16, 8, 6, 7, 5, 26, 20, 26], center: [0, 4, 5, 6, 7],
            rows: t.columns.map((c, k) => [c.no || k + 1, c.name, c.comment, nz(c.type), c.len, c.scale, c.nullable ? 'Y' : 'N', c.pk ? (c.pkSeq > 1 ? String(c.pkSeq) : 'Y') : '', fk.get(t.name + '.' + c.name) || '', c.auto ? (c.default ? c.default + ' / ' : '') + '자동증가' : c.default, '']) };
        });
      } },
    { k: 'index', t: '인덱스 정의서', d: '인덱스명, 구분(PK·UNIQUE·일반), 컬럼 순서, 유형', fill: m => m.indexes.length,
      build: m => [{ name: '인덱스', title: '인덱스 정의서', head: ['No', '테이블명', '테이블 한글명', '인덱스명', '구분', '컬럼 (순서)', '인덱스 유형', '비고'], widths: [6, 28, 22, 32, 9, 40, 14, 24], center: [0, 4],
        rows: m.indexes.map((x, i) => [i + 1, x.table, tcomment(m, x.table), x.name, x.pk === 'Y' ? 'PK' : x.unique === 'Y' ? 'UNIQUE' : '일반', x.columns, x.type, x.note || '']) }] },
    { k: 'constraint', t: '제약조건(관계) 정의서', d: 'PK · FK · UNIQUE · CHECK, 참조 테이블·컬럼, 삭제 규칙', fill: m => m.constraints.length,
      build: m => [{ name: '제약조건', title: '제약조건(관계) 정의서', head: ['No', '테이블명', '테이블 한글명', '제약조건명', '구분', '컬럼', '참조 테이블', '참조 컬럼', '삭제 규칙', '조건 / 비고'], widths: [6, 26, 20, 32, 8, 30, 26, 26, 12, 36], wrap: [9], center: [0, 4],
        rows: m.constraints.map((x, i) => [i + 1, x.table, tcomment(m, x.table), x.name, x.type, x.columns, x.rTable || '', x.rColumns || '', x.deleteRule || '', x.cond || x.note || '']) }] },
    { k: 'sequence', t: '시퀀스 정의서', d: '시퀀스명, 사용 컬럼, 시작값, 증가값, 현재값 (자동증가·IDENTITY 포함)', fill: m => m.sequences.length,
      build: m => [{ name: '시퀀스', title: '시퀀스 정의서', head: ['No', '시퀀스명', '구분', '사용 테이블.컬럼', '시작값', '증가값', '최소값', '최대값', '캐시', '순환', '현재값', '비고'], widths: [6, 32, 14, 30, 9, 8, 9, 22, 7, 6, 14, 22], center: [0, 9],
        rows: m.sequences.map((x, i) => [i + 1, x.name, x.kind, x.owner || '', x.start || '', x.inc || '', x.min || '', x.max || '', x.cache || '', x.cycle || '', x.last || '', x.note || '']) }] },
    { k: 'view', t: '뷰 정의서', d: '뷰명, 설명, 참조 테이블, SELECT 문', fill: m => m.views.length,
      build: m => {
        const names = m.tables.map(t => t.name);
        return [{ name: '뷰', title: '뷰 정의서', head: ['No', '뷰명', '뷰 한글명', '참조 테이블', 'SELECT 문', '비고'], widths: [6, 28, 24, 30, 90, 16], wrap: [3, 4],
          rows: m.views.map((v, i) => { const up = nz(v.text).toUpperCase(); const refs = names.filter(n => new RegExp('(^|[^A-Z0-9_$#])' + n.toUpperCase().replace(/[$#]/g, '\\$&') + '([^A-Z0-9_$#]|$)').test(up)); return [i + 1, v.name, v.comment || '', refs.join('\n'), clip(v.text), '']; }) }];
      } },
    { k: 'program', t: '프로시저·함수·트리거 목록', d: '이름, 종류, 파라미터, 반환, 상태 + 줄 단위 소스 시트 (설명은 직접 써요)', fill: m => m.programs.length,
      build: m => {
        const s = [{ name: '프로그램 목록', title: '프로시저·함수·트리거 목록', head: ['No', '프로그램명', '구분', '대상 테이블', '이벤트', '파라미터', '반환', '상태', '줄 수', '생성일시', '수정일시', '설명 (작성)'], widths: [6, 30, 13, 22, 24, 44, 14, 9, 7, 17, 17, 30], wrap: [5], center: [0, 7, 8],
          rows: m.programs.map((p, i) => [i + 1, p.name, p.type, p.table || '', p.event || '', p.params || '', p.returns || '', p.status || '', p.lines || '', p.created || '', p.updated || '', p.comment || '']) }];
        s.push({ name: '프로그램 소스', title: '프로그램 소스', head: ['프로그램명', '구분', '줄', '소스'], widths: [30, 13, 6, 120], center: [2],
          rows: m.sources.map(x => [x.name, x.type, x.line, clip(x.text)]) });
        return s;
      } },
    { k: 'code', t: '공통코드 정의서', d: '코드그룹, 코드그룹명, 코드, 코드명, 정렬, 사용여부. 코드 테이블을 지정하면 채워져요', fill: m => (m.codes || []).length, special: 'code',
      build: m => [{ name: '공통코드', title: '공통코드 정의서', head: ['No', '코드그룹', '코드그룹명', '코드', '코드명', '정렬순서', '사용여부', '비고'], widths: [6, 24, 24, 14, 30, 9, 9, 24], center: [0, 5, 6],
        rows: (m.codes || []).map((c, i) => [i + 1, c.grp || '', c.grpNm || '', c.code || '', c.name || '', c.ord || '', c.use || '', '']) }] },
    { k: 'erd', t: 'ERD (테이블 관계도)', d: 'FK로 그린 관계도(그림 SVG) + 관계 목록 엑셀. FK가 없으면 컬럼명으로 추정해요', fill: m => relations(m).length, special: 'erd',
      build: m => [{ name: '관계 목록', title: 'ERD 관계 목록', head: ['No', '부모 테이블', '부모 한글명', '부모 컬럼', '자식 테이블', '자식 한글명', '자식 컬럼', '관계명', '근거'], widths: [6, 26, 20, 24, 26, 20, 24, 30, 18], center: [0],
        rows: relations(m).map((r, i) => [i + 1, r.parent, tcomment(m, r.parent), r.pcols, r.child, tcomment(m, r.child), r.ccols, r.name, r.basis]) },
        { name: '테이블 요약', title: 'ERD 테이블 요약', head: ['No', '테이블명', '한글명', 'PK', '참조하는 테이블', '참조받는 테이블'], widths: [6, 28, 24, 30, 36, 36], wrap: [4, 5],
          rows: (() => { const rel = relations(m); return m.tables.map((t, i) => [i + 1, t.name, t.comment, t.columns.filter(c => c.pk).map(c => c.name).join(', '), [...new Set(rel.filter(r => r.child === t.name).map(r => r.parent))].join('\n'), [...new Set(rel.filter(r => r.parent === t.name).map(r => r.child))].join('\n')]); })() }] },
    { k: 'glossary', t: '용어사전·도메인 정의서', d: '컬럼명을 쪼개서 표준단어·표준용어·도메인 초안을 만들어요 (검토 후 확정)', fill: m => m.tables.reduce((a, t) => a + t.columns.length, 0),
      build: m => { const g = glossary(m); return [
        { name: '표준단어', title: '표준단어 사전 (초안)', head: ['No', '영문 약어', '한글 단어', '영문명 (작성)', '확인 사항', '사용 횟수', '사용 예'], widths: [6, 16, 18, 22, 34, 9, 44], center: [0, 5], rows: g.wordRows.map((r, i) => [i + 1, ...r]) },
        { name: '표준용어', title: '표준용어 사전 (초안)', head: ['No', '용어 (한글)', '영문 컬럼명', '데이터타입', '사용 테이블 수', '사용 예', '확인 사항'], widths: [6, 26, 28, 18, 12, 40, 40], center: [0, 4], rows: g.termRows.map((r, i) => [i + 1, ...r]) },
        { name: '도메인', title: '도메인 정의서 (초안)', head: ['No', '도메인 분류', '도메인명', '데이터타입', '길이', '소수', '사용 컬럼 수', '예시 컬럼'], widths: [6, 14, 28, 16, 8, 6, 11, 56], center: [0, 4, 5, 6], rows: g.domRows.map((r, i) => [i + 1, ...r]) }]; } },
    { k: 'migMap', t: '데이터 이행 매핑 정의서', d: 'AS-IS 테이블·컬럼·타입 → TO-BE 테이블·컬럼·타입, 변환 규칙. 대상 DB를 고르면 타입을 바꿔 넣어요', fill: m => m.tables.length, special: 'mig',
      build: (m, ctx) => {
        const from = dialectOf(m), to = ctx.target || from, rows = [];
        let n = 0;
        for (const t of m.tables) for (const c of t.columns) {
          const asis = fullType(c);
          const [tobe, warn] = typeof Engine !== 'undefined' ? Engine.convType(asis, from, to) : [asis, ''];
          const rule = from === to ? '그대로' : tobe.replace(/\s/g, '').toUpperCase() === asis.replace(/\s/g, '').toUpperCase() ? '그대로' : '타입 변환';
          rows.push([++n, t.name, t.comment, c.name, c.comment, asis, c.pk ? 'Y' : '', t.name, c.name, tobe, rule, warn]);
        }
        return [{ name: '이행 매핑', title: `데이터 이행 매핑 정의서 (${DBNAME[from]} → ${DBNAME[to]})`, head: ['No', 'AS-IS 테이블', 'AS-IS 테이블 한글명', 'AS-IS 컬럼', 'AS-IS 컬럼 한글명', 'AS-IS 타입', 'PK', 'TO-BE 테이블', 'TO-BE 컬럼', 'TO-BE 타입', '변환 규칙', '비고'], widths: [6, 24, 20, 24, 20, 18, 5, 24, 24, 20, 12, 40], wrap: [11], center: [0, 6], rows }];
      } },
    { k: 'migVerify', t: '데이터 이행 검증 결과서', d: '테이블별 원본·대상 건수, 차이, 일치 여부. DB 옮기기를 실행했으면 그 결과로 채워요', fill: m => m.tables.length,
      build: m => {
        const run = m.migration;
        if (run && run.copy && run.copy.length) {
          const at = new Date(run.at).toLocaleString('ko-KR');
          return [{ name: '이행 검증', title: '데이터 이행 검증 결과서', pre: [['원본 DB', run.src || ''], ['대상 DB', run.tgt || ''], ['검증 일시', at]],
            head: ['No', 'AS-IS 테이블', '테이블 한글명', 'TO-BE 테이블', '원본 건수', '이행 건수', '차이', '결과', '검증 일시', '비고'], widths: [6, 26, 22, 26, 12, 12, 9, 8, 20, 40], center: [0, 7], wrap: [9],
            rows: run.copy.map((x, i) => [i + 1, x.table, tcomment(m, x.table), x.targetTable || '', x.sourceRows, x.inserted, (x.sourceRows || 0) - (x.inserted || 0), x.ok && x.sourceRows === x.inserted ? '일치' : '불일치', at, x.ok ? (x.skippedColumns && x.skippedColumns.length ? '건너뛴 컬럼: ' + x.skippedColumns.join(', ') : '') : x.message]) }];
        }
        return [{ name: '이행 검증', title: '데이터 이행 검증 결과서', pre: [['원본 DB', ''], ['대상 DB', ''], ['검증 일시', '']],
          head: ['No', 'AS-IS 테이블', '테이블 한글명', 'TO-BE 테이블', '원본 건수', '이행 건수', '차이', '결과', '검증 일시', '비고'], widths: [6, 26, 22, 26, 12, 12, 9, 8, 20, 40], center: [0, 7],
          rows: m.tables.map((t, i) => [i + 1, t.name, t.comment, t.name, t.rows ?? '', '', '', '', '', m.source === 'sample' ? '' : '이행 후 대상 건수를 적어요']) }];
      } },
  ];

  // ================================================================ 엑셀 쓰기 (xlsx-js-style)
  const C = { line: 'BFBFBF', head: 'DDE5F0', label: 'EEF2F7', title: '1F3864' };
  const border = { top: { style: 'thin', color: { rgb: C.line } }, bottom: { style: 'thin', color: { rgb: C.line } }, left: { style: 'thin', color: { rgb: C.line } }, right: { style: 'thin', color: { rgb: C.line } } };
  const F = 'Malgun Gothic';
  const ST = {
    title: { font: { name: F, sz: 16, bold: true, color: { rgb: C.title } }, alignment: { vertical: 'center' } },
    meta: { font: { name: F, sz: 9, color: { rgb: '595959' } } },
    head: { font: { name: F, sz: 10, bold: true }, fill: { fgColor: { rgb: C.head } }, border, alignment: { horizontal: 'center', vertical: 'center', wrapText: true } },
    label: { font: { name: F, sz: 10, bold: true }, fill: { fgColor: { rgb: C.label } }, border, alignment: { vertical: 'center' } },
    cell: { font: { name: F, sz: 10 }, border, alignment: { vertical: 'top' } },
    center: { font: { name: F, sz: 10 }, border, alignment: { vertical: 'top', horizontal: 'center' } },
    wrap: { font: { name: F, sz: 10 }, border, alignment: { vertical: 'top', wrapText: true } },
    big: { font: { name: F, sz: 24, bold: true, color: { rgb: C.title } }, alignment: { horizontal: 'center', vertical: 'center' } },
  };

  function sheetFrom(X, s, meta) {
    const ws = {}, merges = [], ncol = s.head.length;
    let r = 0;
    const put = (row, col, v, st) => { const ref = X.utils.encode_cell({ r: row, c: col }); const num = typeof v === 'number'; ws[ref] = { v: v == null ? '' : v, t: num ? 'n' : 's', s: st }; };
    put(r, 0, s.title, ST.title); merges.push({ s: { r, c: 0 }, e: { r, c: ncol - 1 } }); r++;
    put(r, 0, [meta.system && '시스템명 ' + meta.system, meta.author && '작성자 ' + meta.author, '작성일 ' + (meta.date || today()), meta.version && '버전 ' + meta.version, meta.dbms && 'DBMS ' + meta.dbms, meta.schema && '스키마 ' + meta.schema].filter(Boolean).join('   ·   '), ST.meta);
    merges.push({ s: { r, c: 0 }, e: { r, c: ncol - 1 } }); r += 2;
    if (s.pre) {
      for (const [k, v] of s.pre) { put(r, 0, k, ST.label); merges.push({ s: { r, c: 0 }, e: { r, c: 1 } }); put(r, 1, '', ST.label); put(r, 2, v, ST.cell); for (let c = 3; c < ncol; c++) put(r, c, '', ST.cell); merges.push({ s: { r, c: 2 }, e: { r, c: ncol - 1 } }); r++; }
      r++;
    }
    const headRow = r;
    s.head.forEach((h, c) => put(r, c, h, ST.head)); r++;
    const wrap = new Set(s.wrap || []), center = new Set(s.center || []);
    for (const row of s.rows) {
      for (let c = 0; c < ncol; c++) { const v = row[c]; put(r, c, v === undefined ? '' : v, wrap.has(c) ? ST.wrap : center.has(c) ? ST.center : ST.cell); }
      r++;
    }
    if (!s.rows.length) { for (let k = 0; k < 3; k++) { for (let c = 0; c < ncol; c++) put(r, c, '', ST.cell); r++; } }
    ws['!ref'] = X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(r - 1, headRow), c: ncol - 1 } });
    ws['!merges'] = merges;
    ws['!cols'] = s.widths.map(w => ({ wch: w }));
    ws['!rows'] = [{ hpt: 28 }];
    if (s.rows.length) ws['!autofilter'] = { ref: X.utils.encode_range({ s: { r: headRow, c: 0 }, e: { r: r - 1, c: ncol - 1 } }) };
    return ws;
  }
  function coverSheets(X, docTitle, meta) {
    const ws = {}, put = (r, c, v, st) => { ws[X.utils.encode_cell({ r, c })] = { v, t: 's', s: st }; };
    put(2, 1, meta.system || '시스템명', { font: { name: F, sz: 14, color: { rgb: '595959' } }, alignment: { horizontal: 'center' } });
    put(4, 1, docTitle, ST.big);
    const rows = [['문서명', docTitle], ['시스템명', meta.system || ''], ['버전', meta.version || '1.0'], ['작성일', meta.date || today()], ['작성자', meta.author || ''], ['DBMS', meta.dbms || ''], ['스키마', meta.schema || '']];
    rows.forEach(([k, v], i) => { put(8 + i, 1, k, ST.label); put(8 + i, 2, v, ST.cell); });
    ws['!ref'] = 'A1:D16'; ws['!cols'] = [{ wch: 4 }, { wch: 18 }, { wch: 50 }, { wch: 4 }];
    ws['!merges'] = [{ s: { r: 2, c: 1 }, e: { r: 2, c: 2 } }, { s: { r: 4, c: 1 }, e: { r: 5, c: 2 } }];
    ws['!rows'] = []; ws['!rows'][4] = { hpt: 40 };
    const hist = sheetFrom(X, { title: '개정 이력', head: ['버전', '변경일', '변경 내용', '작성자', '승인자'], widths: [10, 14, 50, 14, 14], center: [0, 1], rows: [[meta.version || '1.0', meta.date || today(), '최초 작성', meta.author || '', '']] }, meta);
    return [['표지', ws], ['개정이력', hist]];
  }

  async function makeWorkbook(keys, model, ctx, withCover) {
    const X = window.XLSX;
    const wb = X.utils.book_new();
    const meta = Object.assign({}, ctx.meta, { dbms: model.product || DBNAME[model.dbType] || '', schema: model.schema || '' });
    const docTitle = keys.length > 1 ? 'DB 산출물 정의서' : DOCS.find(d => d.k === keys[0]).t;
    const used = new Set();
    const add = (name, ws) => { let nm = name.slice(0, 31), i = 2; while (used.has(nm.toUpperCase())) nm = name.slice(0, 27) + '~' + i++; used.add(nm.toUpperCase()); X.utils.book_append_sheet(wb, ws, nm); };
    if (withCover) for (const [n, ws] of coverSheets(X, docTitle, meta)) add(n, ws);
    // 테이블 정의서(테이블마다 시트)는 시트가 많아서 맨 뒤에
    const order = keys.filter(k => k !== 'tableDef').concat(keys.includes('tableDef') ? ['tableDef'] : []);
    for (const k of order) {
      const doc = DOCS.find(d => d.k === k);
      for (const s of doc.build(model, ctx)) add(s.name, sheetFrom(X, s, meta));
    }
    return { wb, docTitle };
  }
  function save(wb, fileName) {
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    blobSave(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fileName);
  }
  function blobSave(blob, fileName) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fileName;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  const safeName = s => nz(s).replace(/[\\/:*?"<>|]+/g, '_').trim();

  // ================================================================ ERD 그림 (SVG)
  function erdSvg(m, opt = {}) {
    const rels = relations(m), maxCols = opt.maxCols || 12;
    const deg = new Map(m.tables.map(t => [t.name, 0]));
    for (const r of rels) { deg.set(r.parent, (deg.get(r.parent) || 0) + 1); deg.set(r.child, (deg.get(r.child) || 0) + 1); }
    // 관계가 있는 테이블끼리 가깝게: 연결 덩어리별로 묶고, 덩어리 안에서는 연결 많은 순
    const adj = new Map(m.tables.map(t => [t.name, new Set()]));
    for (const r of rels) { if (adj.has(r.parent) && adj.has(r.child)) { adj.get(r.parent).add(r.child); adj.get(r.child).add(r.parent); } }
    const seen = new Set(), order = [];
    const starts = [...m.tables].sort((a, b) => deg.get(b.name) - deg.get(a.name));
    for (const t of starts) {
      if (seen.has(t.name)) continue;
      const q = [t.name]; seen.add(t.name);
      while (q.length) { const x = q.shift(); order.push(x); for (const y of [...adj.get(x)].sort((a, b) => deg.get(b) - deg.get(a))) if (!seen.has(y)) { seen.add(y); q.push(y); } }
    }
    const byName = new Map(m.tables.map(t => [t.name, t]));
    const fkCols = new Set(rels.flatMap(r => r.ccols.split(/,\s*/).map(c => r.child + '.' + c)));
    const W = 250, HH = 34, RH = 18, GX = 90, GY = 60;
    const per = Math.max(1, Math.ceil(Math.sqrt(order.length * 1.6)));
    const boxes = new Map();
    const X0 = 60;
    let y = 50, rowMax = 0;
    order.forEach((name, i) => {
      const t = byName.get(name);
      const cols = [...t.columns.filter(c => c.pk), ...t.columns.filter(c => !c.pk && fkCols.has(name + '.' + c.name)), ...t.columns.filter(c => !c.pk && !fkCols.has(name + '.' + c.name))];
      const shown = cols.slice(0, maxCols), more = cols.length - shown.length;
      const h = HH + (shown.length + (more ? 1 : 0)) * RH + 10;
      const col = i % per;
      if (col === 0 && i) { y += rowMax + GY; rowMax = 0; }
      boxes.set(name, { x: X0 + col * (W + GX), y, w: W, h, t, shown, more });
      rowMax = Math.max(rowMax, h);
    });
    const width = X0 + Math.min(per, order.length) * (W + GX) - GX + 60, height = y + rowMax + 30;
    const e = esc;
    let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Malgun Gothic, Apple SD Gothic Neo, sans-serif" font-size="12">`;
    svg += '<defs><marker id="one" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="10" markerHeight="10" orient="auto"><path d="M9 0 V10 M5 0 V10" stroke="#44546A" stroke-width="1.4" fill="none"/></marker>'
      + '<marker id="many" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="12" markerHeight="12" orient="auto-start-reverse"><path d="M1 6 L11 0 M1 6 L11 12 M1 6 L11 6" stroke="#44546A" stroke-width="1.4" fill="none"/></marker></defs>';
    svg += `<rect width="100%" height="100%" fill="#ffffff"/>`;
    // 선 먼저: 상자 사이 빈 통로(세로 틈·가로 틈)로만 다니게 해서 다른 상자를 가로지르지 않아요
    rels.forEach((r, k) => {
      const a = boxes.get(r.child), b = boxes.get(r.parent);
      if (!a || !b) return;
      const off = ((k % 7) - 3) * 4;
      let d;
      if (a === b) d = `M${a.x + a.w} ${a.y + 12} h${GX / 3} v24 h-${GX / 3}`;
      else {
        const acx = a.x + a.w / 2, bcx = b.x + b.w / 2;
        const aRight = bcx >= acx, bLeft = acx < bcx;
        const x1 = aRight ? a.x + a.w : a.x, y1 = a.y + 17 + off / 2;
        const x2 = bLeft ? b.x : b.x + b.w, y2 = b.y + 17 - off / 2;
        const cx1 = x1 + (aRight ? GX / 2 : -GX / 2) + off, cx2 = x2 + (bLeft ? -GX / 2 : GX / 2) + off;
        if (a.y === b.y && Math.abs(cx1 - cx2) < GX) d = `M${x1} ${y1} H${(cx1 + cx2) / 2} V${y2} H${x2}`;
        else { const yc = b.y - GY / 2 + off; d = `M${x1} ${y1} H${cx1} V${yc} H${cx2} V${y2} H${x2}`; }
      }
      svg += `<path d="${d}" fill="none" stroke="#44546A" stroke-width="1.3" ${r.basis === 'FK' ? '' : 'stroke-dasharray="5 4"'} marker-start="url(#many)" marker-end="url(#one)"><title>${e(r.child + '.' + r.ccols + ' → ' + r.parent + '.' + r.pcols + ' (' + r.basis + ')')}</title></path>`;
    });
    for (const bx of boxes.values()) {
      const { x, y: by, w, h, t, shown, more } = bx;
      svg += `<g><rect x="${x}" y="${by}" width="${w}" height="${h}" rx="4" fill="#ffffff" stroke="#8EA9C1"/>`;
      svg += `<rect x="${x}" y="${by}" width="${w}" height="${HH}" rx="4" fill="#DDE5F0" stroke="#8EA9C1"/>`;
      svg += `<text x="${x + 10}" y="${by + 15}" font-weight="700">${e(t.name)}</text><text x="${x + 10}" y="${by + 29}" fill="#595959" font-size="11">${e(t.comment || '')}</text>`;
      shown.forEach((c, i) => {
        const yy = by + HH + 16 + i * RH, fk = fkCols.has(t.name + '.' + c.name);
        const tag = c.pk ? 'PK' : fk ? 'FK' : '';
        svg += `<text x="${x + 10}" y="${yy}" font-size="10" fill="${c.pk ? '#C00000' : '#2E75B6'}" font-weight="700">${tag}</text>`;
        svg += `<text x="${x + 34}" y="${yy}" ${c.pk ? 'font-weight="700"' : ''}>${e(c.name.length > 22 ? c.name.slice(0, 21) + '…' : c.name)}</text>`;
        svg += `<text x="${x + w - 8}" y="${yy}" text-anchor="end" fill="#7F7F7F" font-size="10">${e(fullType(c).slice(0, 18))}</text>`;
      });
      if (more) svg += `<text x="${x + 34}" y="${by + HH + 16 + shown.length * RH}" fill="#7F7F7F" font-size="11">… 외 ${more}개 컬럼</text>`;
      svg += '</g>';
    }
    svg += '</svg>';
    return { svg, rels: rels.length, inferred: rels.length && rels[0].basis !== 'FK', width, height };
  }

  window.Docs = { DOCS, SAMPLE, fromApi, fromExcel, relations, glossary, makeWorkbook, save, blobSave, erdSvg, safeName, today, DBNAME, DIA, isLocal, fullType, alignWords };
})();
