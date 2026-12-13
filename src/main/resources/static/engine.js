/* SQL 마이그레이션 변환기 엔진 (변환기 페이지와 같은 코드) */
const Engine=(()=>{
const NAMES={ora:'Oracle / Tibero',my:'MariaDB / MySQL',pg:'PostgreSQL',ms:'SQL Server'};
const ID='(?:\\uE000\\d+\\uE001|[A-Za-z_][\\w$#]*)';
const QN=ID+'(?:\\s*\\.\\s*'+ID+')*';
const NB='(?<![\\w$#.\\uE001])';
const NV='(\\d+|\\uE000\\d+\\uE001|\\?|:[A-Za-z_]\\w*)';
const PHG=/(\d+)/g;
const HAS=/\d+/;
const TAG=/<\/?[A-Za-z][\w:.-]*(?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*\s*\/?>/y;
const RES=new Set('SELECT FROM WHERE ORDER GROUP BY TABLE USER DATE LEVEL COMMENT SIZE KEY INDEX DESC ASC NUMBER CHECK OPTION MODE ROWS TYPE VALUE VALUES TIMESTAMP UID ACCESS FILE START LIMIT RANK ROW SESSION RESOURCE'.split(' '));
const KW=new Set('AS FROM WHERE AND OR NOT IN LIKE IS THEN ELSE WHEN END ON BY SELECT EXISTS BETWEEN JOIN UNION ORDER GROUP HAVING'.split(' '));

function close(s,o){let d=0;for(let i=o;i<s.length;i++){const c=s[i];if(c==='(')d++;else if(c===')'){d--;if(!d)return i;}}return -1;}
function openBack(s,c){let d=0;for(let i=c;i>=0;i--){const ch=s[i];if(ch===')')d++;else if(ch==='('){d--;if(!d)return i;}}return -1;}
function split(t){const r=[];let d=0,st=0;for(let i=0;i<t.length;i++){const c=t[i];if(c==='(')d++;else if(c===')')d--;else if(c===','&&!d){r.push(t.slice(st,i));st=i+1;}}r.push(t.slice(st));return r;}
function stmtEnd(s,p){let d=0;for(let i=p;i<s.length;i++){const c=s[i];if(c==='(')d++;else if(c===')'){if(!d)return i;d--;}else if(c===';'&&!d)return i;}return s.length;}
function selectBack(s,p){let d=0;for(let i=p-1;i>=0;i--){const c=s[i];if(c===')')d++;else if(c==='('){if(!d)return -1;d--;}else if(!d&&(c==='s'||c==='S')&&/^select(?![\w$#])/i.test(s.slice(i,i+7))&&!/[\w$#]/.test(s[i-1]||' '))return i+6;}return -1;}
function depth0(t){let p;do{p=t;t=t.replace(/\([^()]*\)/g,' ');}while(t!==p);return t;}
function lastAs(t){let d=0,pos=-1;for(let i=0;i<t.length;i++){const c=t[i];if(c==='(')d++;else if(c===')')d--;else if(!d&&/^\sAS\s/i.test(t.slice(i,i+4)))pos=i;}return pos;}
const simple=x=>/^[\w$#.:?]+$/.test(x)||(/^[\w$#.]+\s*\(/.test(x)&&close(x,x.indexOf('('))===x.length-1);
const wrap=x=>simple(x)?x:'('+x+')';

function parseTypeAt(t){
  const m=/^([A-Za-z_]\w*)(\s+(?:VARYING|PRECISION|RAW)\b)?/i.exec(t);if(!m)return null;
  const name=(m[1]+(m[2]?' '+m[2].trim():'')).toUpperCase();let i=m[0].length,args=[];
  const r=/^\s*\(/.exec(t.slice(i));
  if(r){const o=i+r[0].length-1,c=close(t,o);if(c>0){args=split(t.slice(o+1,c)).map(x=>x.trim());i=c+1;}}
  const mods=[];
  for(;;){const mm=/^\s+(UNSIGNED|ZEROFILL|WITH(?:OUT)?\s+(?:LOCAL\s+)?TIME\s+ZONE)\b/i.exec(t.slice(i));if(!mm)break;mods.push(mm[1].toUpperCase().replace(/\s+/g,' '));i+=mm[0].length;}
  return {name,args,mods,len:i};
}

function canon(T,from,opt,W,sv){
  const N=T.name,a=T.args,un=T.mods.includes('UNSIGNED'),tz=T.mods.some(x=>/^WITH (LOCAL )?TIME ZONE$/.test(x));
  const n0=a[0]!=null&&a[0]!==''?a[0].trim():null,isMax=n0&&/^MAX$/i.test(n0);
  const num=(x,d)=>{const v=parseInt(String(x??'').replace(/[^\d-]/g,''),10);return isNaN(v)?d:v;};
  const L=d=>num(n0&&n0.replace(/\s*(BYTE|CHAR)$/i,''),d);
  const bump={tinyint:'smallint',smallint:'int',int:'bigint'};
  const I=k=>un?(k==='bigint'?{k:'decimal',p:20,s:0}:{k:bump[k]}):{k};
  switch(N){
    case 'VARCHAR2':case 'VARCHAR':case 'CHARACTER VARYING':
      if(isMax)return{k:'text'};
      if(n0==null)return from==='pg'?{k:'text'}:{k:'varchar',n:255};
      if(from==='ora'&&!/CHAR$/i.test(n0))W('Oracle 문자열 길이는 바이트 기준이라, 문자 기준인 대상에서는 그대로 둬도 한글이 넉넉하게 들어가요');
      return{k:'varchar',n:L(255)};
    case 'NVARCHAR2':case 'NVARCHAR':return isMax?{k:'text'}:{k:'nvarchar',n:L(255)};
    case 'CHAR':case 'CHARACTER':case 'BPCHAR':case 'NCHAR':return{k:'char',n:L(1),nat:N==='NCHAR'};
    case 'CLOB':case 'NCLOB':case 'LONG':case 'TEXT':case 'TINYTEXT':case 'MEDIUMTEXT':case 'LONGTEXT':case 'NTEXT':case 'CITEXT':return{k:'text'};
    case 'NUMBER':{
      if(n0==null)return{k:'number'};
      const p=n0==='*'?38:num(n0,38),s=num(a[1],0);
      if(s>0)return{k:'decimal',p,s};if(s<0)return{k:'decimal',p:p-s,s:0};
      if(opt.intNumber){if(p<=2)return{k:'tinyint'};if(p<=4)return{k:'smallint'};if(p<=9)return{k:'int'};if(p<=18)return{k:'bigint'};}
      return{k:'decimal',p,s:0};}
    case 'NUMERIC':case 'DECIMAL':case 'DEC':
      if(n0==null)return from==='my'?{k:'decimal',p:10,s:0}:from==='ms'?{k:'decimal',p:18,s:0}:{k:'number'};
      return{k:'decimal',p:num(n0,38),s:num(a[1],0)};
    case 'TINYINT':return from==='ms'?{k:'smallint'}:I('tinyint');
    case 'SMALLINT':case 'INT2':case 'YEAR':return I('smallint');
    case 'MEDIUMINT':case 'INT':case 'INTEGER':case 'INT4':return I('int');
    case 'BIGINT':case 'INT8':return I('bigint');
    case 'SIGNED':case 'UNSIGNED':return{k:'bigint'};
    case 'SERIAL':case 'SERIAL4':return{k:'int',ident:true};
    case 'BIGSERIAL':case 'SERIAL8':return{k:'bigint',ident:true};
    case 'SMALLSERIAL':case 'SERIAL2':return{k:'smallint',ident:true};
    case 'FLOAT':return from==='my'?{k:'float'}:{k:'double'};
    case 'BINARY_FLOAT':case 'REAL':case 'FLOAT4':return{k:'float'};
    case 'BINARY_DOUBLE':case 'DOUBLE':case 'DOUBLE PRECISION':case 'FLOAT8':return{k:'double'};
    case 'MONEY':case 'SMALLMONEY':return{k:'decimal',p:19,s:4};
    case 'DATE':if(from==='ora'){W('Oracle DATE는 시각까지 저장해서 날짜+시간 타입으로 바꿨어요');return{k:'datetime',f:0};}return{k:'date'};
    case 'DATETIME':return{k:'datetime',f:from==='ms'?3:num(n0,0)};
    case 'SMALLDATETIME':return{k:'datetime',f:0};
    case 'DATETIME2':return{k:'datetime',f:Math.min(6,num(n0,7))};
    case 'TIMESTAMP':
      if(from==='ms'){W('SQL Server TIMESTAMP는 날짜가 아니라 rowversion이에요');return{k:'binary',n:8};}
      if(tz)return{k:'tstz',f:Math.min(6,num(n0,6))};
      return{k:'datetime',f:Math.min(6,num(n0,from==='my'?0:6))};
    case 'TIMESTAMPTZ':case 'DATETIMEOFFSET':return{k:'tstz',f:Math.min(6,num(n0,6))};
    case 'TIME':case 'TIMETZ':return{k:'time'};
    case 'BOOLEAN':case 'BOOL':return{k:'bool'};
    case 'BIT':return from==='my'&&num(n0,1)>1?{k:'bigint'}:{k:'bool'};
    case 'BLOB':case 'TINYBLOB':case 'MEDIUMBLOB':case 'LONGBLOB':case 'BYTEA':case 'IMAGE':case 'LONG RAW':case 'BFILE':return{k:'blob'};
    case 'RAW':case 'VARBINARY':return isMax?{k:'blob'}:{k:'varbinary',n:L(255)};
    case 'BINARY':return{k:'binary',n:L(1)};
    case 'JSON':case 'JSONB':return{k:'json'};
    case 'UUID':case 'UNIQUEIDENTIFIER':return{k:'uuid'};
    case 'XMLTYPE':case 'XML':W('XML 타입은 문자열 타입으로 바꿨어요');return{k:'text'};
    case 'ENUM':W('ENUM은 문자열로 바꿨어요. 허용값은 CHECK 제약조건으로 추가하세요');return{k:'varchar',n:Math.max(1,...a.map(x=>(sv(x)||'').length))};
    case 'SET':W('SET 타입은 문자열로 바꿨어요');return{k:'varchar',n:255};
    case 'ROWID':case 'UROWID':W('ROWID 타입은 문자열로 바꿨어요');return{k:'varchar',n:18};
  }
  return null;
}

function render(c,to,opt,W){
  const k=c.k;
  if(to==='ora')switch(k){
    case 'varchar':if(c.n>4000){W('4000자가 넘어서 CLOB으로 바꿨어요');return 'CLOB';}return `VARCHAR2(${c.n} CHAR)`;
    case 'nvarchar':return c.n>2000?'NCLOB':`NVARCHAR2(${c.n})`;
    case 'char':return c.nat?`NCHAR(${c.n})`:`CHAR(${c.n})`;
    case 'text':return 'CLOB';
    case 'tinyint':return 'NUMBER(3)';case 'smallint':return 'NUMBER(5)';case 'int':return 'NUMBER(10)';case 'bigint':return 'NUMBER(19)';
    case 'decimal':return c.s?`NUMBER(${Math.min(c.p,38)},${c.s})`:`NUMBER(${Math.min(c.p,38)})`;
    case 'number':return 'NUMBER';
    case 'float':return 'BINARY_FLOAT';case 'double':return 'BINARY_DOUBLE';
    case 'date':return 'DATE';
    case 'datetime':return c.f>0?`TIMESTAMP(${c.f})`:'DATE';
    case 'tstz':return `TIMESTAMP(${c.f}) WITH TIME ZONE`;
    case 'time':W('Oracle에는 TIME 타입이 없어서 문자열(HH24:MI:SS)로 바꿨어요');return 'VARCHAR2(8)';
    case 'bool':W('Oracle 23ai 이전과 Tibero에는 BOOLEAN 컬럼이 없어서 NUMBER(1)로 바꿨어요');return 'NUMBER(1)';
    case 'blob':return 'BLOB';
    case 'varbinary':return c.n<=2000?`RAW(${c.n})`:'BLOB';
    case 'binary':return `RAW(${c.n})`;
    case 'json':W('JSON은 CLOB으로 바꿨어요 (Oracle 21c 이상은 JSON 타입이 있어요)');return 'CLOB';
    case 'uuid':return 'VARCHAR2(36)';
  }
  if(to==='my')switch(k){
    case 'varchar':case 'nvarchar':if(c.n>16383){W('VARCHAR 16383자가 넘어서 LONGTEXT로 바꿨어요');return 'LONGTEXT';}return `VARCHAR(${c.n})`;
    case 'char':return c.n>255?`VARCHAR(${c.n})`:`CHAR(${c.n})`;
    case 'text':return 'LONGTEXT';
    case 'tinyint':return 'TINYINT';case 'smallint':return 'SMALLINT';case 'int':return 'INT';case 'bigint':return 'BIGINT';
    case 'decimal':return `DECIMAL(${Math.min(c.p,65)},${Math.min(c.s,30)})`;
    case 'number':W('자릿수 없는 NUMBER는 DECIMAL(38,10)으로 바꿨어요. 실제 데이터를 보고 자릿수를 정하세요');return 'DECIMAL(38,10)';
    case 'float':return 'FLOAT';case 'double':return 'DOUBLE';
    case 'date':return 'DATE';
    case 'datetime':return c.f?`DATETIME(${c.f})`:'DATETIME';
    case 'tstz':W('MariaDB에는 시간대를 담는 타입이 없어서 DATETIME으로 바꿨어요 (UTC로 저장 권장)');return c.f?`DATETIME(${c.f})`:'DATETIME';
    case 'time':return 'TIME';case 'bool':return 'TINYINT(1)';
    case 'blob':return 'LONGBLOB';
    case 'varbinary':return `VARBINARY(${c.n})`;case 'binary':return `BINARY(${c.n})`;
    case 'json':return 'JSON';case 'uuid':return 'CHAR(36)';
  }
  if(to==='pg')switch(k){
    case 'varchar':case 'nvarchar':return `VARCHAR(${c.n})`;
    case 'char':return `CHAR(${c.n})`;
    case 'text':return 'TEXT';
    case 'tinyint':case 'smallint':return 'SMALLINT';case 'int':return 'INTEGER';case 'bigint':return 'BIGINT';
    case 'decimal':return c.s?`NUMERIC(${c.p},${c.s})`:`NUMERIC(${c.p})`;
    case 'number':return 'NUMERIC';
    case 'float':return 'REAL';case 'double':return 'DOUBLE PRECISION';
    case 'date':return 'DATE';
    case 'datetime':return c.f===6?'TIMESTAMP':`TIMESTAMP(${c.f})`;
    case 'tstz':return c.f===6?'TIMESTAMPTZ':`TIMESTAMPTZ(${c.f})`;
    case 'time':return 'TIME';case 'bool':return 'BOOLEAN';
    case 'blob':case 'varbinary':case 'binary':return 'BYTEA';
    case 'json':return 'JSONB';case 'uuid':return 'UUID';
  }
  if(to==='ms')switch(k){
    case 'varchar':return opt.msN?(c.n>4000?'NVARCHAR(MAX)':`NVARCHAR(${c.n})`):(c.n>8000?'VARCHAR(MAX)':`VARCHAR(${c.n})`);
    case 'nvarchar':return c.n>4000?'NVARCHAR(MAX)':`NVARCHAR(${c.n})`;
    case 'char':return c.nat||opt.msN&&c.n>1?`NCHAR(${c.n})`:`CHAR(${c.n})`;
    case 'text':return opt.msN?'NVARCHAR(MAX)':'VARCHAR(MAX)';
    case 'tinyint':case 'smallint':return 'SMALLINT';case 'int':return 'INT';case 'bigint':return 'BIGINT';
    case 'decimal':return `DECIMAL(${Math.min(c.p,38)},${c.s})`;
    case 'number':W('자릿수 없는 NUMBER는 DECIMAL(38,10)으로 바꿨어요. 실제 데이터를 보고 자릿수를 정하세요');return 'DECIMAL(38,10)';
    case 'float':return 'REAL';case 'double':return 'FLOAT';
    case 'date':return 'DATE';
    case 'datetime':return `DATETIME2(${c.f})`;
    case 'tstz':return `DATETIMEOFFSET(${c.f})`;
    case 'time':return 'TIME';case 'bool':return 'BIT';
    case 'blob':return 'VARBINARY(MAX)';
    case 'varbinary':return c.n<=8000?`VARBINARY(${c.n})`:'VARBINARY(MAX)';
    case 'binary':return `BINARY(${c.n})`;
    case 'json':return 'NVARCHAR(MAX)';case 'uuid':return 'UNIQUEIDENTIFIER';
  }
  return null;
}
const IDENT={ora:' GENERATED BY DEFAULT AS IDENTITY',my:' AUTO_INCREMENT',pg:' GENERATED BY DEFAULT AS IDENTITY',ms:' IDENTITY(1,1)'};

/* date formats: canonical = Oracle style */
const ORA_T=[['YYYY','%Y','yyyy'],['YY','%y','yy'],['MONTH','%M','MMMM'],['MON','%b','MMM'],['MM','%m','MM'],['DDD','%j','ddd'],['DD','%d','dd'],['DAY','%W','dddd'],['DY','%a','ddd'],['HH24','%H','HH'],['HH12','%h','hh'],['HH','%h','hh'],['MI','%i','mm'],['SS','%s','ss'],['FF6','%f','ffffff'],['FF3','%f','fff'],['FF','%f','ffffff'],['AM','%p','tt'],['PM','%p','tt']];
function oraTo(f,to){
  if(to==='ora')return f;
  let r='',i=0;const ix=to==='my'?1:2;
  while(i<f.length){
    if(f[i]==='"'){const j=f.indexOf('"',i+1),e=j<0?f.length:j,lit=f.slice(i+1,e);r+=to==='pg'?'"'+lit+'"':to==='my'?lit.replace(/%/g,'%%'):lit.replace(/([A-Za-z])/g,'\\$1');i=e+1;continue;}
    if(to!=='pg'&&/^FM/i.test(f.slice(i,i+2))){i+=2;continue;}
    const t=ORA_T.find(t=>f.substr(i,t[0].length).toUpperCase()===t[0]);
    if(t){r+=to==='pg'?({FF3:'MS',FF6:'US',FF:'US'}[t[0]]||f.substr(i,t[0].length)):t[ix];i+=t[0].length;continue;}
    const c=f[i];r+=to==='my'&&c==='%'?'%%':to==='ms'&&/[A-Za-z]/.test(c)?'\\'+c:c;i++;
  }
  return r;
}
const MY_T={Y:'YYYY',y:'YY',m:'MM',c:'MM',d:'DD',e:'DD',H:'HH24',k:'HH24',h:'HH12',I:'HH12',l:'HH12',i:'MI',s:'SS',S:'SS',f:'FF6',p:'AM',M:'MONTH',b:'MON',W:'DAY',a:'DY',j:'DDD',T:'HH24:MI:SS'};
function myToOra(f){let r='',lit='';const fl=()=>{if(lit){r+=/[A-Za-z]/.test(lit)?'"'+lit+'"':lit;lit='';}};
  for(let i=0;i<f.length;i++){if(f[i]==='%'&&i+1<f.length){const k=f[i+1];if(k==='%'){lit+='%';i++;continue;}if(MY_T[k]){fl();r+=MY_T[k];i++;continue;}}lit+=f[i];}
  fl();return r;}
const NET_T=[['yyyy','YYYY'],['yy','YY'],['MMMM','MONTH'],['MMM','MON'],['MM','MM'],['M','MM'],['dddd','DAY'],['ddd','DY'],['dd','DD'],['d','DD'],['HH','HH24'],['H','HH24'],['hh','HH12'],['h','HH12'],['mm','MI'],['m','MI'],['ss','SS'],['s','SS'],['ffffff','FF6'],['fff','FF3'],['tt','AM']];
function netToOra(f){let r='',i=0;while(i<f.length){if(f[i]==='\\'){r+='"'+(f[i+1]||'')+'"';i+=2;continue;}const t=NET_T.find(t=>f.startsWith(t[0],i));if(t){r+=t[1];i+=t[0].length;continue;}const c=f[i];r+=/[A-Za-z]/.test(c)?'"'+c+'"':c;i++;}return r;}
const MS_STY={112:['YYYYMMDD',8],23:['YYYY-MM-DD',10],120:['YYYY-MM-DD HH24:MI:SS',19],121:['YYYY-MM-DD HH24:MI:SS.FF3',23],108:['HH24:MI:SS',8],102:['YYYY.MM.DD',10],111:['YYYY/MM/DD',10]};
const styleOf=f=>{const u=f.toUpperCase().trim();for(const k in MS_STY)if(MS_STY[k][0]===u)return [k,MS_STY[k][1]];return null;};
const isNumFmt=f=>/^[\sFM90,.$LGDVS+-]+$/i.test(f)&&/[90]/.test(f);
const MSU={day:'DAY',dd:'DAY',d:'DAY',dy:'DAY',month:'MONTH',mm:'MONTH',m:'MONTH',year:'YEAR',yy:'YEAR',yyyy:'YEAR',hour:'HOUR',hh:'HOUR',minute:'MINUTE',mi:'MINUTE',n:'MINUTE',second:'SECOND',ss:'SECOND',s:'SECOND',week:'WEEK',wk:'WEEK',ww:'WEEK'};
const PGU={day:'DAY',days:'DAY',hour:'HOUR',hours:'HOUR',minute:'MINUTE',minutes:'MINUTE',min:'MINUTE',mins:'MINUTE',second:'SECOND',seconds:'SECOND',sec:'SECOND',secs:'SECOND',month:'MONTH',months:'MONTH',mon:'MONTH',mons:'MONTH',year:'YEAR',years:'YEAR',week:'WEEK',weeks:'WEEK'};

function convert(src,from,to,o){
  const opt=Object.assign({unquote:true,noSchema:false,intNumber:true,todo:true,myOpts:true,msN:true},o||{});
  if(from===to)return{out:src,changes:[],warns:[],notes:['출발과 도착이 같아서 그대로 뒀어요.']};
  const P=[],CH=new Map(),WR=new Map(),NOTE=[];
  const chg=k=>CH.set(k,(CH.get(k)||0)+1);
  const warn=k=>WR.set(k,(WR.get(k)||0)+1);
  const put=(type,text,x)=>{P.push(Object.assign({type,text},x||{}));return ''+(P.length-1)+'';};
  const todo=m=>{warn(m);return opt.todo?put('raw',' /* TODO: '+m+' */'):'';};
  const pOf=t=>{const m=/^\s*(\d+)\s*$/.exec(t||'');return m?P[+m[1]]:null;};
  const strVal=t=>{const p=pOf(t);return p&&p.type==='str'?p.val:null;};
  const str=v=>put('str',"'"+v.replace(/'/g,"''")+"'",{val:v,gen:true});
  const plain=t=>t.replace(PHG,(_,i)=>P[i].type==='ident'?P[i].val:P[i].type==='str'?P[i].val:P[i].text).replace(/\s+/g,'');
  const parts=q=>q.split(/\s*\.\s*/);
  const lastName=q=>{const p=parts(q);return p[p.length-1];};
  const dropS=q=>opt.noSchema?lastName(q):q;
  const sv=x=>{const v=strVal(x);return v!=null?v:x.replace(/^'|'$/g,'');};
  const isDateish=e=>/(DATE|DT|DTM|YMD|TIME|_AT|TS)\b/i.test(plain(e))||[...e.matchAll(PHG)].some(m=>P[+m[1]].date);

  /* ---------- protect strings, comments, identifiers, MyBatis ---------- */
  function protect(t){
    let o='',i=0;const n=t.length;
    const unesc=x=>({n:'\n',t:'\t','0':'\0',r:'\r'}[x]??x);
    while(i<n){
      const c=t[i],c2=t.substr(i,2);
      if(c2==='/*'){const j=t.indexOf('*/',i+2),e=j<0?n:j+2,tx=t.slice(i,e);o+=put('comment',tx,{hint:/^\/\*\+/.test(tx)});i=e;continue;}
      if(c2==='--'){let j=t.indexOf('\n',i);if(j<0)j=n;o+=put('comment',t.slice(i,j));i=j;continue;}
      if((c==='#'||c==='$')&&t[i+1]==='{'){const j=t.indexOf('}',i),e=j<0?n:j+1;o+=put('bind',t.slice(i,e));i=e;continue;}
      if(c==='#'&&from==='my'){let j=t.indexOf('\n',i);if(j<0)j=n;o+=put('comment',t.slice(i,j),{hash:true});i=j;continue;}
      if(t.startsWith('<![CDATA[',i)){o+=put('tag','<![CDATA[',{cdata:true});i+=9;continue;}
      if(t.startsWith(']]>',i)){o+=put('tag',']]>',{cdataEnd:true});i+=3;continue;}
      if(c==='<'){TAG.lastIndex=i;const m=TAG.exec(t);if(m){o+=put('tag',m[0]);i+=m[0].length;continue;}}
      if(c==="'"||(c==='"'&&from==='my')){
        let j=i+1,v='';
        for(;j<n;j++){const d=t[j];if(from==='my'&&d==='\\'&&j+1<n){v+=unesc(t[j+1]);j++;continue;}if(d===c){if(t[j+1]===c){v+=c;j++;continue;}break;}v+=d;}
        const e=Math.min(n,j+1);o+=put('str',t.slice(i,e),{val:v,q:c});i=e;continue;}
      if(c==='"'||(c==='`'&&from==='my')||(c==='['&&from==='ms')){
        const ec=c==='['?']':c,j=t.indexOf(ec,i+1),e=j<0?n:j+1;o+=put('ident',t.slice(i,e),{val:t.slice(i+1,j<0?n:j)});i=e;continue;}
      o+=c;i++;
    }
    return o;
  }
  function restore(t){
    let k=0;
    while(HAS.test(t)&&k++<8)t=t.replace(PHG,(_,i)=>rp(P[+i]));
    return t;
  }
  function rp(p){
    switch(p.type){
      case 'comment':
        if(p.hash&&to!=='my'){chg('# 주석 → -- 주석');return '--'+p.text.slice(1);}
        if(p.hint&&from==='ora'&&to!=='ora')warn('Oracle 힌트 /*+ ... */는 대상 DB에서 무시돼요. 실행계획을 따로 확인하세요');
        return p.text;
      case 'cmt':return p.used?'':(p.alt||'');
      case 'str':{
        const esc=v=>"'"+v.replace(/'/g,"''")+"'";
        if(to==='my'&&/\\/.test(p.val)&&(p.gen||from!=='my')){chg('문자열 백슬래시 이스케이프 (MySQL)');return "'"+p.val.replace(/\\/g,'\\\\').replace(/'/g,"''")+"'";}
        if(p.gen)return p.text;
        if(from==='my'&&to!=='my'&&(p.q==='"'||/\\/.test(p.text)))return esc(p.val);
        return p.text;}
      case 'ident':{
        const v=p.val;
        if(opt.unquote&&/^([A-Z][A-Z0-9_$#]*|[a-z][a-z0-9_$#]*)$/.test(v)&&!RES.has(v.toUpperCase())){chg('따옴표 식별자 풀기');return v;}
        return to==='my'?'`'+v+'`':to==='ms'?'['+v+']':'"'+v+'"';}
      default:return p.text;
    }
  }

  /* ---------- helpers ---------- */
  function calls(s,names,fn,label){
    const re=new RegExp(NB+'('+names+')\\s*\\(','gi');
    const ms=[...s.matchAll(re)].map(m=>({i:m.index,o:m.index+m[0].length-1,n:m[1]}));
    for(let k=ms.length-1;k>=0;k--){
      const {i,o,n}=ms[k],c=close(s,o);if(c<0)continue;
      const inner=s.slice(o+1,c),a=split(inner).map(x=>x.trim());
      const r=fn(a,n.toUpperCase(),inner,s,c);
      if(r==null)continue;
      const text=typeof r==='object'?r.text:r,end=typeof r==='object'?r.end:c+1;
      if(text!==s.slice(i,end)&&label)chg(label);
      s=s.slice(0,i)+text+s.slice(end);
    }
    return s;
  }
  function backTrail(s,e){
    for(;;){let k=e;while(k>0&&/\s/.test(s[k-1]))k--;
      if(s[k-1]===''){const o=s.lastIndexOf('',k-1),p=P[+s.slice(o+1,k-1)];
        if(p&&(p.type==='comment'||p.cdataEnd||p.type==='tag'&&/^<\/(select|insert|update|delete|sql)\b/i.test(p.text))){e=o;continue;}}
      return k;}
  }
  function caseFwd(s,j){const re=/\b(CASE|END)\b/gi;re.lastIndex=j;let d=0,m;while((m=re.exec(s))){d+=/CASE/i.test(m[1])?1:-1;if(!d)return m.index+3;}return -1;}
  function caseBack(s,k){const all=[...s.slice(0,k+3).matchAll(/\b(CASE|END)\b/gi)];let d=0;for(let x=all.length-1;x>=0;x--){d+=/END/i.test(all[x][1])?1:-1;if(!d)return all[x].index;}return -1;}
  function unitBack(s,j){
    if(j<0)return -1;const c=s[j];
    if(c===')'){const o=openBack(s,j);if(o<0)return -1;let k=o;while(k>0&&/[\w$#]/.test(s[k-1]))k--;return k;}
    if(c===''){let k=s.lastIndexOf('',j);if(k>0&&/[Nn]/.test(s[k-1])&&!/[\w$#]/.test(s[k-2]||' '))k--;return k;}
    if(/[\w$#?]/.test(c)){let k=j;while(k>0&&/[\w$#:?]/.test(s[k-1]))k--;if(/^END$/i.test(s.slice(k,j+1))){const cs=caseBack(s,k);if(cs>=0)return cs;}return k;}
    return -1;
  }
  function termBack(s,i){
    let j=i-1;while(j>=0&&/\s/.test(s[j]))j--;let st=unitBack(s,j);if(st<0)return -1;
    for(;;){let k=st-1;while(k>=0&&/\s/.test(s[k]))k--;if(s[k]==='.'){let k2=k-1;while(k2>=0&&/\s/.test(s[k2]))k2--;const st2=unitBack(s,k2);if(st2<0)break;st=st2;continue;}break;}
    return st;
  }
  function unitFwd(s,j){
    if(j>=s.length)return -1;const c=s[j];
    if(c==='(') {const e=close(s,j);return e<0?-1:e+1;}
    if(c==='')return s.indexOf('',j)+1;
    if((c==='N'||c==='n')&&s[j+1]==='')return s.indexOf('',j)+1;
    if(/[\w$#:?]/.test(c)){let k=j;while(k<s.length&&/[\w$#:?]/.test(s[k]))k++;const w=s.slice(j,k);
      if(/^CASE$/i.test(w)){const e=caseFwd(s,j);return e<0?-1:e;}
      const m=/^\s*\(/.exec(s.slice(k));if(m&&!KW.has(w.toUpperCase())){const e=close(s,k+m[0].length-1);return e<0?-1:e+1;}
      return k;}
    return -1;
  }
  function termFwd(s,i){
    let j=i;while(j<s.length&&/\s/.test(s[j]))j++;let e=unitFwd(s,j);if(e<0)return -1;
    for(;;){let k=e;while(k<s.length&&/\s/.test(s[k]))k++;if(s[k]==='.'&&s[k+1]!=='.'){let k2=k+1;while(k2<s.length&&/\s/.test(s[k2]))k2++;const e2=unitFwd(s,k2);if(e2<0)break;e=e2;continue;}break;}
    return e;
  }
  function dateAdd(e,n,u){
    u=u.toUpperCase();n=String(n).trim();
    const neg=/^-/.test(n),abs=n.replace(/^-\s*/,''),lit=/^\d+(\.\d+)?$/.test(abs),A=lit?abs:wrap(abs);
    if(to==='ora'){
      if(u==='WEEK'){u='DAY';if(lit)n=(neg?'-':'')+(abs*7);else n=(neg?'-':'')+'('+abs+') * 7';return dateAdd(e,n,u);}
      if(u==='MONTH')return `ADD_MONTHS(${e}, ${n})`;
      if(u==='YEAR')return `ADD_MONTHS(${e}, ${lit?(neg?'-':'')+(abs*12):wrap(n)+' * 12'})`;
      const dv={DAY:'',HOUR:'/24',MINUTE:'/1440',SECOND:'/86400'}[u];if(dv==null)return null;
      return `${wrap(e)} ${neg?'-':'+'} ${A}${dv}`;}
    if(to==='my')return `${e} ${neg?'-':'+'} INTERVAL ${A} ${u}`;
    if(to==='pg')return lit?`${e} ${neg?'-':'+'} INTERVAL ${str(abs+' '+u.toLowerCase())}`:`${e} ${neg?'-':'+'} ${A} * INTERVAL ${str('1 '+u.toLowerCase())}`;
    return `DATEADD(${u}, ${n}, ${e})`;
  }
  const castT=c=>{
    if(to==='my')switch(c.k){case 'varchar':case 'nvarchar':case 'char':return c.n?`CHAR(${c.n})`:'CHAR';case 'text':return 'CHAR';
      case 'tinyint':case 'smallint':case 'int':case 'bigint':return 'SIGNED';case 'decimal':return `DECIMAL(${Math.min(c.p,65)},${c.s})`;case 'number':return 'DECIMAL(38,10)';
      case 'float':case 'double':return 'DOUBLE';case 'date':return 'DATE';case 'datetime':case 'tstz':return 'DATETIME';case 'time':return 'TIME';}
    if(to==='ora'&&c.k==='text')return 'VARCHAR2(4000)';
    if(to==='ms'&&c.k==='varchar'&&c.n===255)return opt.msN?'NVARCHAR(255)':'VARCHAR(255)';
    return render(c,to,opt,()=>{});
  };
  const mapCast=ty=>{const T=parseTypeAt(ty.trim());if(!T)return null;const c=canon(T,from,opt,()=>{},sv);return c?castT(c):null;};

  /* ---------- DDL ---------- */
  function convCol(t,ctx){
    const m=new RegExp('^('+ID+')(\\s+)').exec(t);if(!m)return t;
    const rest=t.slice(m[0].length),T=parseTypeAt(rest);if(!T)return t;
    if(/^(NOT|NULL|DEFAULT|PRIMARY|REFERENCES|CHECK|UNIQUE|SET|DROP|TYPE)$/.test(T.name))return t;
    let after=rest.slice(T.len),ident=false,comment=null;
    after=after.replace(/\s+GENERATED\s+(?:ALWAYS|BY\s+DEFAULT(?:\s+ON\s+NULL)?)\s+AS\s+IDENTITY(?:\s*\([^)]*\))?/i,()=>{ident=true;return '';});
    after=after.replace(/\s+AUTO_INCREMENT\b/i,()=>{ident=true;return '';});
    after=after.replace(/\s+IDENTITY\s*(?:\(\s*\d+\s*,\s*\d+\s*\))?/i,()=>{ident=true;return '';});
    after=after.replace(/\s+COMMENT\s+(\d+)/i,(x,p)=>{comment=p;return '';});
    after=after.replace(/\s+ON\s+UPDATE\s+(?:CURRENT_TIMESTAMP|NOW)(?:\s*\(\s*\d*\s*\))?/i,x=>{if(to==='my')return x;warn('ON UPDATE CURRENT_TIMESTAMP는 대상 DB에 없어요. 트리거나 애플리케이션에서 갱신하세요');return '';});
    if(to!=='my')after=after.replace(/\s+(?:CHARACTER\s+SET|CHARSET)\s+\w+/gi,'').replace(/\s+COLLATE\s+\w+/gi,'');
    if(from==='ora')after=after.replace(/\s+(ENABLE|VALIDATE)\b/gi,'');
    const raw=rest.slice(0,T.len).trim();
    const c=canon(T,from,opt,warn,sv);let ty=raw;
    if(!c)warn(`알 수 없는 타입 ${T.name}은 그대로 뒀어요`);
    else{if(c.ident)ident=true;if(ident&&c.k==='decimal'&&c.p<=20&&!c.s)c.k='bigint';ty=render(c,to,opt,warn)||raw;if(ty.replace(/\s/g,'').toUpperCase()!==raw.replace(/\s/g,'').toUpperCase())chg('컬럼 타입 변환');
      if(c.k==='bool'&&(to==='ora'||to==='ms'))after=after.replace(/\bDEFAULT\s+TRUE\b/gi,'DEFAULT 1').replace(/\bDEFAULT\s+FALSE\b/gi,'DEFAULT 0');
      if(c.k==='bool'&&to==='pg')after=after.replace(/\bDEFAULT\s+(?:b?'?)([01])'?(?=\s|$)/gi,(x,v)=>'DEFAULT '+(v==='1'?'TRUE':'FALSE'));}
    if(to==='ora'){const dm=/\s+DEFAULT\s+([\s\S]+?)(?=\s+(?:NOT\s+NULL|NULL|PRIMARY|UNIQUE|CHECK|REFERENCES|CONSTRAINT|COMMENT)\b|\s*$)/i.exec(after);if(dm&&dm.index>0&&/\S/.test(after.slice(0,dm.index))){after=dm[0]+after.slice(0,dm.index)+after.slice(dm.index+dm[0].length);chg('DEFAULT 위치를 NOT NULL 앞으로 (Oracle 규칙)');}}
    if(ident){chg('자동 증가 컬럼 문법');if(to==='ora')warn('IDENTITY 컬럼은 Oracle 12c 이상이에요. Tibero나 구버전이면 시퀀스 + 트리거로 바꾸세요');}
    let txt=m[1]+m[2]+ty+(ident?IDENT[to]:'')+after;
    if(comment){
      if(to==='my')txt+=' COMMENT '+comment;
      else{ctx.extras.push(to==='ms'?msCmt(ctx.tq,m[1],comment):`COMMENT ON COLUMN ${ctx.tq}.${m[1]} IS ${comment}`);chg('컬럼 COMMENT → '+(to==='ms'?'sp_addextendedproperty':'COMMENT ON'));}
    }else if(to==='my'&&ctx.tKey){
      const cc=P.find(p=>p.type==='cmt'&&!p.used&&p.key===ctx.tKey+'.'+plain(m[1]).toLowerCase());
      if(cc){cc.used=true;txt+=' COMMENT '+cc.ph;chg('COMMENT ON → 컬럼 COMMENT');}
    }
    return txt;
  }
  function msCmt(tq,col,ph){
    const ps=parts(tq),tb=plain(ps[ps.length-1]),sch=ps.length>1?plain(ps[ps.length-2]):'dbo';
    return put('raw',`EXEC sp_addextendedproperty ${str('MS_Description')}, N${ph}, ${str('SCHEMA')}, ${str(sch)}, ${str('TABLE')}, ${str(tb)}`+(col?`, ${str('COLUMN')}, ${str(plain(col))}`:''));
  }
  function convItem(it,ctx){
    const lead=/^\s*/.exec(it)[0],trail=/\s*$/.exec(it)[0];let t=it.trim();if(!t)return it;
    if(/^(CONSTRAINT|PRIMARY\s+KEY|UNIQUE|FOREIGN\s+KEY|CHECK|KEY|INDEX|FULLTEXT|SPATIAL)\b/i.test(t)){
      if(from==='ora'){t=t.replace(/\s+USING\s+INDEX\b[\s\S]*?(?=\s+(?:ENABLE|DISABLE)\b|$)/i,()=>{chg('제약조건 USING INDEX 옵션 제거');return '';}).replace(/\s+(ENABLE|VALIDATE|NOVALIDATE)\b/gi,'');}
      if(from==='my'){
        t=t.replace(/\s+USING\s+(BTREE|HASH)\b/gi,'');
        const km=new RegExp('^(?:(UNIQUE)\\s+)?(?:KEY|INDEX)\\s+('+ID+')?\\s*(\\([\\s\\S]*\\))$','i').exec(t);
        if(km&&to!=='my'){
          const nm=km[2]||('IX_'+ctx.tKey+'_'+(ctx.extras.length+1));
          if(km[1]){chg('UNIQUE KEY → UNIQUE 제약조건');return lead+`CONSTRAINT ${nm} UNIQUE ${km[3]}`+trail;}
          ctx.extras.push(`CREATE INDEX ${nm} ON ${ctx.tq} ${km[3]}`);chg('테이블 안 KEY → CREATE INDEX로 분리');return null;}
        if(/^(FULLTEXT|SPATIAL)\b/i.test(t)&&to!=='my'){ctx.extras.push(todo('FULLTEXT/SPATIAL 인덱스는 대상 DB 방식으로 따로 만드세요').trim()+' -- '+plain(t));return null;}
      }
      return lead+t+trail;
    }
    return lead+convCol(t,ctx)+trail;
  }
  function ddl(s){
    let m;
    if((from==='ora'||from==='pg')&&(to==='my'||to==='ms')){
      s=s.replace(new RegExp('\\bCOMMENT\\s+ON\\s+(TABLE|COLUMN)\\s+('+QN+')\\s+IS\\s+(\\uE000\\d+\\uE001)\\s*;?','gi'),(all,kind,q,ph)=>{
        const ps=parts(q),isCol=/COLUMN/i.test(kind),col=isCol?ps.pop():null,tq=ps.join('.');
        if(to==='ms'){chg('COMMENT ON → sp_addextendedproperty');return msCmt(tq,col,ph)+';';}
        return put('cmt','',{key:plain(ps[ps.length-1]).toLowerCase()+(isCol?'.'+plain(col).toLowerCase():''),ph,isCol,tq:dropS(tq),col});
      });
    }
    const ct=new RegExp('\\bCREATE\\s+((?:GLOBAL\\s+)?TEMPORARY\\s+)?TABLE\\s+(IF\\s+NOT\\s+EXISTS\\s+)?('+QN+')\\s*\\(','gi');
    while((m=ct.exec(s))){
      const o=m.index+m[0].length-1,c=close(s,o);if(c<0)break;
      const q=m[3],tKey=plain(lastName(q)).toLowerCase(),tq=dropS(q);
      if(tq!==q)chg('스키마 접두어 제거');
      const e=stmtEnd(s,c+1),tail=s.slice(c+1,e),semi=s[e]===';';
      const extras=[],ctx={tq,tKey,extras};let tCmt=null;
      const items=split(s.slice(o+1,c)).map(it=>convItem(it,ctx)).filter(x=>x!=null);
      if(from==='my'){const cm=/\bCOMMENT\s*=?\s*(\d+)/i.exec(tail);if(cm)tCmt=cm[1];}
      const core=tail.replace(/\bCOMMENT\s*=?\s*\d+/i,'').trim();
      if(core)chg(from==='ora'?'TABLESPACE 등 물리 저장 옵션 제거':'테이블 옵션 (ENGINE, CHARSET 등) 정리');
      let tailNew='';
      if(to==='my'){const cc=P.find(p=>p.type==='cmt'&&!p.used&&p.key===tKey);if(cc){cc.used=true;tCmt=cc.ph;chg('COMMENT ON TABLE → 테이블 COMMENT');}
        tailNew=(opt.myOpts?' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4':'')+(tCmt?' COMMENT='+tCmt:'');}
      else if(tCmt){extras.unshift(to==='ms'?msCmt(tq,null,tCmt):`COMMENT ON TABLE ${tq} IS ${tCmt}`);}
      if(m[1]&&to!=='ora')warn('GLOBAL TEMPORARY 테이블은 일반 테이블로 바꿨어요. 대상 DB의 임시 테이블 방식을 확인하세요');
      let body=items.join(',');if(!/\n\s*$/.test(body))body+='\n';
      let rep=`CREATE ${m[1]&&to==='ora'?m[1]:''}TABLE ${m[2]&&to!=='ora'?m[2]:''}${tq} (${body})${tailNew};`;
      for(const x of extras)rep+='\n'+x+';';
      s=s.slice(0,m.index)+rep+s.slice(semi?e+1:e);
      ct.lastIndex=m.index+rep.length;
    }
    for(const p of P)if(p.type==='cmt'&&!p.used){
      if(p.isCol)p.alt=todo(`입력에 ${plain(p.tq)} CREATE TABLE이 없어서 컬럼 주석을 못 붙였어요. ALTER TABLE ... MODIFY 컬럼 타입 COMMENT로 추가하세요`).trim()+` -- ${plain(p.tq)}.${plain(p.col)} = `+p.ph;
      else{p.alt=`ALTER TABLE ${p.tq} COMMENT = ${p.ph};`;chg('COMMENT ON TABLE → ALTER TABLE COMMENT');}
    }
    const at=new RegExp('\\bALTER\\s+TABLE\\s+('+QN+')\\s+(ADD|MODIFY|ALTER\\s+COLUMN)\\s+(?:COLUMN\\s+)?','gi');
    while((m=at.exec(s))){
      const q=m[1],op=m[2].toUpperCase().replace(/\s+/g,' ');let p=m.index+m[0].length,body,endAt;
      if(s[p]==='('){const c=close(s,p);if(c<0)break;body=split(s.slice(p+1,c));endAt=c+1;}
      else{const e=stmtEnd(s,p);body=[s.slice(p,e)];endAt=e;if(split(body[0]).length>1){warn('ALTER TABLE에 작업이 여러 개면 하나씩 확인하세요');continue;}}
      const first=body[0].trim();
      if(/^(CONSTRAINT|PRIMARY|UNIQUE|FOREIGN|CHECK|INDEX|KEY)\b/i.test(first))continue;
      if(from==='pg'&&op==='ALTER COLUMN'&&!/\bTYPE\b/i.test(first))continue;
      const tq=dropS(q),ctx={tq,tKey:null,extras:[]};
      const cols=body.map(b=>{let t=b.trim();if(op==='ALTER COLUMN')t=t.replace(new RegExp('^('+ID+')\\s+(?:SET\\s+DATA\\s+)?TYPE\\s+','i'),'$1 ');return convCol(t,ctx);});
      const nm=t=>new RegExp('^('+ID+')').exec(t)[1];
      let rep;
      if(op==='ADD')rep=to==='ora'?`ALTER TABLE ${tq} ADD (${cols.join(', ')})`:to==='ms'?`ALTER TABLE ${tq} ADD ${cols.join(', ')}`:`ALTER TABLE ${tq} `+cols.map(c=>'ADD COLUMN '+c).join(', ');
      else if(to==='ora')rep=`ALTER TABLE ${tq} MODIFY (${cols.join(', ')})`;
      else if(to==='my')rep=`ALTER TABLE ${tq} `+cols.map(c=>'MODIFY COLUMN '+c).join(', ');
      else{
        const ps=cols.map(c=>{const n=nm(c),r=c.slice(n.length).trim(),T=parseTypeAt(r),ty=T?r.slice(0,T.len).trim():r,rest=T?r.slice(T.len):'';
          return{n,ty,nn:/\bNOT\s+NULL\b/i.test(rest),nul:/(^|\s)NULL\b/i.test(rest.replace(/NOT\s+NULL/ig,'')),def:(/\bDEFAULT\s+([\s\S]+?)(?=\s+(?:NOT\s+)?NULL\b|\s*$)/i.exec(rest)||[])[1]};});
        if(to==='pg')rep=`ALTER TABLE ${tq} `+ps.map(p=>[`ALTER COLUMN ${p.n} TYPE ${p.ty}`,p.nn?`ALTER COLUMN ${p.n} SET NOT NULL`:p.nul?`ALTER COLUMN ${p.n} DROP NOT NULL`:null,p.def?`ALTER COLUMN ${p.n} SET DEFAULT ${p.def}`:null].filter(Boolean).join(', ')).join(', ');
        else{rep=ps.map(p=>`ALTER TABLE ${tq} ALTER COLUMN ${p.n} ${p.ty}${p.nn?' NOT NULL':p.nul?' NULL':''}`).join(';\n');if(ps.some(p=>p.def))warn('SQL Server는 ALTER COLUMN으로 DEFAULT를 못 바꿔요. ADD CONSTRAINT ... DEFAULT를 쓰세요');}
      }
      chg('ALTER TABLE 컬럼 문법');
      s=s.slice(0,m.index)+rep+s.slice(endAt);at.lastIndex=m.index+rep.length;
    }
    const ci=new RegExp('\\bCREATE\\s+(UNIQUE\\s+)?INDEX\\s+('+QN+')\\s+ON\\s+('+QN+')\\s*\\(','gi');
    while((m=ci.exec(s))){
      const o=m.index+m[0].length-1,c=close(s,o);if(c<0)break;
      const e=stmtEnd(s,c+1),tail=s.slice(c+1,e);
      if(tail.trim())chg('인덱스 물리 옵션 제거');
      const idx=to==='ora'?dropS(m[2]):lastName(m[2]),tb=dropS(m[3]);
      if(idx!==m[2]||tb!==m[3])chg('스키마 접두어 제거');
      const rep=`CREATE ${m[1]||''}INDEX ${idx} ON ${tb} `+s.slice(o,c+1);
      s=s.slice(0,m.index)+rep+s.slice(e);ci.lastIndex=m.index+rep.length;
    }
    s=s.replace(new RegExp('\\bCREATE\\s+SEQUENCE\\s+(IF\\s+NOT\\s+EXISTS\\s+)?('+QN+')([^;]*)','gi'),(all,ine,q,tail)=>{
      let t=tail;const big=/\bMAXVALUE\s+(\d{19,})/i.exec(t);
      if(big&&to!=='ora'&&BigInt(big[1])>9223372036854775807n){t=t.replace(/\s*\bMAXVALUE\s+\d+/i,'');chg('시퀀스 MAXVALUE 범위 정리');}
      if(to==='pg'){t=t.replace(/\s*\bNOCACHE\b/gi,'').replace(/\bNOCYCLE\b/gi,'NO CYCLE').replace(/\bNOMAXVALUE\b/gi,'NO MAXVALUE').replace(/\bNOMINVALUE\b/gi,'NO MINVALUE');}
      if(to==='ms'){t=t.replace(/\bNOCACHE\b/gi,'NO CACHE').replace(/\bNOCYCLE\b/gi,'NO CYCLE').replace(/\bNOMAXVALUE\b/gi,'NO MAXVALUE').replace(/\bNOMINVALUE\b/gi,'NO MINVALUE');if(!/\bAS\s+\w+/i.test(t))t=' AS BIGINT'+t;}
      if(to==='ora'||to==='my'){t=t.replace(/\bNO\s+CACHE\b/gi,'NOCACHE').replace(/\bNO\s+CYCLE\b/gi,'NOCYCLE').replace(/\bNO\s+MAXVALUE\b/gi,'NOMAXVALUE').replace(/\bNO\s+MINVALUE\b/gi,'NOMINVALUE').replace(/\s+AS\s+(BIGINT|INT|INTEGER|SMALLINT)\b/i,'');}
      if(to==='my')warn('시퀀스는 MariaDB 10.3 이상에서만 돼요. MySQL이면 AUTO_INCREMENT로 바꾸세요');
      if(to!=='ora')t=t.replace(/\s*\b(NOORDER|ORDER)\b/gi,'');
      t=t.replace(/[ \t]{2,}/g,' ');
      if(t!==tail)chg('CREATE SEQUENCE 옵션');
      return `CREATE SEQUENCE ${ine&&to!=='ora'?ine:''}${dropS(q)}${t}`;
    });
    return s;
  }

  /* ---------- now / today ---------- */
  function nowStep(s){
    const B={ora:{T:'TRUNC(SYSDATE)',N:'SYSDATE',S:'SYSTIMESTAMP'},my:{T:'CURDATE()',N:'NOW()',S:'NOW(6)'},pg:{T:'CURRENT_DATE',N:'NOW()',S:'NOW()'},ms:{T:'CAST(GETDATE() AS DATE)',N:'GETDATE()',S:'SYSDATETIME()'}}[to];
    const emit=(k,whole,off,ar)=>{
      let t=B[k];
      if(/\bDEFAULT\s*$/i.test(whole.slice(Math.max(0,off-24),off))&&(to==='my'||to==='pg')&&k!=='T')t=to==='my'&&k==='S'?'CURRENT_TIMESTAMP(6)':'CURRENT_TIMESTAMP';
      if(ar){const r=dateAdd(t,ar.n,ar.u);if(r){t=r;chg('현재 시각 ± 기간 계산');}}
      else chg('현재 날짜·시각 함수');
      return put('raw',t,{date:true});
    };
    if(from==='ora')s=s.replace(new RegExp(NB+'(TRUNC\\s*\\(\\s*SYSDATE\\s*\\)|SYSTIMESTAMP|SYSDATE|CURRENT_DATE)(?![\\w$#]|\\s*\\()(?:\\s*([+-])\\s*(\\d+(?:\\.\\d+)?)(?:\\s*\\/\\s*(24|1440|86400))?(?![\\w.]|\\s*[*\\/]))?','gi'),
      (all,k,op,n,dv,off,whole)=>emit(/TRUNC/i.test(k)?'T':/SYSTIMESTAMP/i.test(k)?'S':'N',whole,off,op?{n:(op==='-'?'-':'')+n,u:{24:'HOUR',1440:'MINUTE',86400:'SECOND'}[dv]||'DAY'}:null));
    if(from==='my')s=s.replace(new RegExp(NB+'(NOW|SYSDATE|CURRENT_TIMESTAMP|LOCALTIMESTAMP|LOCALTIME|CURDATE|CURRENT_DATE|UTC_TIMESTAMP)(?![\\w$#])(\\s*\\(\\s*(\\d*)\\s*\\))?(?:\\s*([+-])\\s*INTERVAL\\s+(\\d+)\\s+(DAY|HOUR|MINUTE|SECOND|MONTH|YEAR|WEEK)\\b)?','gi'),
      (all,k,par,fsp,op,n,u,off,whole)=>{
        if(!par&&/^(NOW|SYSDATE|CURDATE|UTC_TIMESTAMP)$/i.test(k))return all;
        if(/UTC/i.test(k))warn('UTC_TIMESTAMP()는 현재 시각으로 바꿨어요. 시간대를 확인하세요');
        return emit(/DATE$/i.test(k)&&!/SYSDATE/i.test(k)?'T':+fsp>0?'S':'N',whole,off,op?{n:(op==='-'?'-':'')+n,u}:null);});
    if(from==='pg')s=s.replace(new RegExp(NB+'(NOW\\s*\\(\\s*\\)|CURRENT_TIMESTAMP|LOCALTIMESTAMP|CURRENT_DATE|CLOCK_TIMESTAMP\\s*\\(\\s*\\)|STATEMENT_TIMESTAMP\\s*\\(\\s*\\))(?![\\w$#])(?:\\s*([+-])\\s*INTERVAL\\s+(\\uE000\\d+\\uE001))?','gi'),
      (all,k,op,ph,off,whole)=>{let ar=null;if(op){const v=strVal(ph),mm=v&&/^\s*(\d+)\s*([a-z]+)\s*$/i.exec(v);if(mm&&PGU[mm[2].toLowerCase()])ar={n:(op==='-'?'-':'')+mm[1],u:PGU[mm[2].toLowerCase()]};else return all;}
        return emit(/CURRENT_DATE/i.test(k)?'T':'N',whole,off,ar);});
    if(from==='ms')s=s.replace(new RegExp(NB+'(GETDATE\\s*\\(\\s*\\)|SYSDATETIME\\s*\\(\\s*\\)|CURRENT_TIMESTAMP|GETUTCDATE\\s*\\(\\s*\\)|SYSUTCDATETIME\\s*\\(\\s*\\))(?![\\w$#])','gi'),
      (all,k,off,whole)=>{if(/UTC/i.test(k))warn('UTC 함수는 현재 시각으로 바꿨어요. 시간대를 확인하세요');return emit(/SYSDATETIME/i.test(k)?'S':'N',whole,off,null);});
    return s;
  }

  /* ---------- functions ---------- */
  function funcs(s){
    const C=(n,fn,l)=>{s=calls(s,n,fn,l);};
    const toChar=(e,f)=>{
      if(to==='ora')return `TO_CHAR(${e}, ${str(f)})`;
      if(to==='pg')return `TO_CHAR(${e}, ${str(oraTo(f,'pg'))})`;
      if(to==='my')return `DATE_FORMAT(${e}, ${str(oraTo(f,'my'))})`;
      const st=styleOf(f);if(st)return `CONVERT(VARCHAR(${st[1]}), ${e}, ${st[0]})`;
      warn('SQL Server FORMAT()은 느려요. 대량 조회면 CONVERT 스타일 코드를 검토하세요');return `FORMAT(${e}, ${str(oraTo(f,'ms'))})`;};
    const toDate=(e,f)=>{
      if(to==='ora')return `TO_DATE(${e}, ${str(f)})`;
      if(to==='pg')return /HH|MI|SS/i.test(f)?`TO_TIMESTAMP(${e}, ${str(oraTo(f,'pg'))})`:`TO_DATE(${e}, ${str(oraTo(f,'pg'))})`;
      if(to==='my')return `STR_TO_DATE(${e}, ${str(oraTo(f,'my'))})`;
      const st=styleOf(f);if(st)return `CONVERT(DATETIME2(0), ${e}, ${st[0]})`;
      warn('문자열 → 날짜 변환 형식이 SQL Server 스타일 코드에 없어서 TRY_CONVERT로 바꿨어요');return `TRY_CONVERT(DATETIME2(0), ${e})`;};
    const castStr=e=>({ora:`TO_CHAR(${e})`,my:`CAST(${e} AS CHAR)`,pg:`CAST(${e} AS VARCHAR)`,ms:`CAST(${e} AS NVARCHAR(4000))`})[to];
    const castDt=e=>({ora:`CAST(${e} AS DATE)`,my:`CAST(${e} AS DATETIME)`,pg:`CAST(${e} AS TIMESTAMP)`,ms:`CAST(${e} AS DATETIME2)`})[to];

    C('CAST',(a,n,inner)=>{const k=lastAs(inner);if(k<0)return null;const e=inner.slice(0,k).trim(),t=mapCast(inner.slice(k).replace(/^\s*AS\s+/i,''));return t?`CAST(${e} AS ${t})`:null;},'CAST 대상 타입');
    if(from==='my')C('ISNULL',a=>a.length===1?`(${a[0]} IS NULL)`:null,'ISNULL(x) → x IS NULL');
    const ns={ora:'NVL',my:'IFNULL',ms:'ISNULL'}[from],nt={ora:'NVL',my:'IFNULL',pg:'COALESCE',ms:'ISNULL'}[to];
    if(ns)C(ns,a=>a.length===2?`${nt}(${a[0]}, ${a[1]})`:null,`${ns}() → ${nt}()`);
    if(from==='my')C('IF',a=>a.length===3?`CASE WHEN ${a[0]} THEN ${a[1]} ELSE ${a[2]} END`:null,'IF() → CASE');
    if(from==='ms')C('IIF',a=>a.length===3?`CASE WHEN ${a[0]} THEN ${a[1]} ELSE ${a[2]} END`:null,'IIF() → CASE');
    if(from==='ora'){
      C('NVL2',a=>a.length===3?`CASE WHEN ${a[0]} IS NOT NULL THEN ${a[1]} ELSE ${a[2]} END`:null,'NVL2() → CASE');
      C('DECODE',a=>{
        if(a.length<3)return null;const e=a[0],pr=[];let i=1;for(;i+1<a.length;i+=2)pr.push([a[i],a[i+1]]);const d=i<a.length?a[i]:null;
        const hn=pr.some(p=>/^NULL$/i.test(p[0]));
        let r=hn?'CASE'+pr.map(([k,v])=>/^NULL$/i.test(k)?` WHEN ${e} IS NULL THEN ${v}`:` WHEN ${e} = ${k} THEN ${v}`).join(''):`CASE ${e}`+pr.map(([k,v])=>` WHEN ${k} THEN ${v}`).join('');
        return r+(d!=null?` ELSE ${d}`:'')+' END';},'DECODE() → CASE');
    }
    /* date ↔ string */
    if(from==='ora'||from==='pg'){
      C('TO_CHAR',(a,n,inner)=>{
        if(a.length===2){const f=strVal(a[1]);
          if(f==null){if(to==='ora'||to==='pg')return null;return `TO_CHAR(${inner})`+todo('포맷이 바인드 변수라 직접 바꿔야 해요');}
          if(isNumFmt(f)){if(to==='ora'||to==='pg')return null;return `TO_CHAR(${inner})`+todo('숫자 포맷 TO_CHAR는 FORMAT() 등으로 직접 바꾸세요');}
          const ff=from==='pg'?f.replace(/MS/g,'FF3').replace(/US/g,'FF6'):f;
          if(to==='pg'&&from==='ora'&&!/FF/i.test(f))return null;
          if(to==='ora'&&from==='pg'&&!/MS|US/.test(f))return null;
          return toChar(a[0],ff);}
        if(a.length===1&&to!=='ora'&&to!=='pg')return castStr(a[0]);
        return null;},'TO_CHAR() 날짜 포맷');
      C('TO_DATE|TO_TIMESTAMP',(a,n)=>{
        if(a.length===2){const f=strVal(a[1]);if(f==null)return to==='ora'||to==='pg'?null:`${n}(${a.join(', ')})`+todo('날짜 포맷이 바인드 변수라 직접 바꿔야 해요');
          if(to==='pg'&&from==='ora'&&!/FF/i.test(f))return n==='TO_DATE'&&/HH|MI|SS/i.test(f)?`TO_TIMESTAMP(${a[0]}, ${a[1]})`:null;
          if(to==='ora'&&from==='pg')return `${n}(${a[0]}, ${a[1]})`;
          return toDate(a[0],f);}
        if(a.length===1&&to!=='ora'&&to!=='pg')return castDt(a[0]);
        return null;},'TO_DATE() → 대상 DB 날짜 변환');
    }
    if(from==='my'){
      C('DATE_FORMAT',a=>{const f=a.length===2&&strVal(a[1]);return f!=null&&f!==false?toChar(a[0],myToOra(f)):null;},'DATE_FORMAT() → 대상 DB 날짜 포맷');
      C('STR_TO_DATE',a=>{const f=a.length===2&&strVal(a[1]);return f!=null&&f!==false?toDate(a[0],myToOra(f)):null;},'STR_TO_DATE() → 대상 DB 날짜 변환');
    }
    if(from==='ms'){
      C('FORMAT',a=>{const f=a.length>=2&&strVal(a[1]);if(!f||!/[yMdHhms]/.test(f)||/^[#0,.NnCcPp]/.test(f))return null;return toChar(a[0],netToOra(f));},'FORMAT() 날짜 포맷');
      C('CONVERT',a=>{
        if(a.length===3&&MS_STY[a[2]]){const f=MS_STY[a[2]][0];return /CHAR/i.test(a[0])?toChar(a[1],f):toDate(a[1],f);}
        if(a.length===2){const t=mapCast(a[0]);if(t)return `CAST(${a[1]} AS ${t})`;}
        return null;},'CONVERT() → 대상 DB 문법');
      C('TRY_CONVERT',a=>{if(a.length!==2)return null;const t=mapCast(a[0]);if(!t)return null;return to==='pg'||to==='ora'?`CAST(${a[1]} AS ${t})`+todo('TRY_CONVERT는 실패 시 NULL인데 CAST는 에러가 나요'):`CAST(${a[1]} AS ${t})`;},'TRY_CONVERT() → CAST');
    }
    if(from==='my')C('CONVERT',a=>{if(a.length!==2||/^USING\b/i.test(a[1]))return null;const t=mapCast(a[1]);return t?`CAST(${a[0]} AS ${t})`:null;},'CONVERT() → CAST');
    /* TRUNC */
    if(from==='ora'){
      const dt=(e,u)=>to==='my'?{day:`DATE(${e})`,month:`CAST(DATE_FORMAT(${e}, ${str('%Y-%m-01')}) AS DATE)`,year:`MAKEDATE(YEAR(${e}), 1)`}[u]
        :to==='pg'?`DATE_TRUNC(${str(u)}, ${e})`:{day:`CAST(${e} AS DATE)`,month:`DATEFROMPARTS(YEAR(${e}), MONTH(${e}), 1)`,year:`DATEFROMPARTS(YEAR(${e}), 1, 1)`}[u];
      C('TRUNC',(a,n,inner)=>{
        const e=a[0];
        if(a.length===2){const f=strVal(a[1]);
          if(f!=null){const u=f.toUpperCase(),k=/^(MM|MON|MONTH|RM)$/.test(u)?'month':/^(YYYY|YY|YEAR|Y|SYYYY|SYEAR)$/.test(u)?'year':/^(DD|DDD|J)$/.test(u)?'day':null;return k?dt(e,k):`TRUNC(${inner})`+todo('TRUNC 날짜 단위를 직접 바꾸세요');}
          return to==='my'?`TRUNCATE(${e}, ${a[1]})`:to==='ms'?`ROUND(${e}, ${a[1]}, 1)`:null;}
        if(a.length===1){
          if(isDateish(e))return dt(e,'day');
          if(to==='pg')return null;
          return (to==='my'?`TRUNCATE(${e}, 0)`:`ROUND(${e}, 0, 1)`)+todo('TRUNC 인자가 날짜인지 숫자인지 확인하세요');}
        return null;},'TRUNC() → 날짜/숫자 자르기');
    }
    /* date add */
    if(from==='ora')C('ADD_MONTHS',a=>a.length===2?dateAdd(a[0],a[1],'MONTH'):null,'ADD_MONTHS() → 대상 DB 날짜 더하기');
    if(from==='my')C('DATE_ADD|DATE_SUB|ADDDATE|SUBDATE',(a,n)=>{
      if(a.length!==2)return null;const neg=/SUB/.test(n);
      const im=/^INTERVAL\s+([\s\S]+?)\s+(DAY|HOUR|MINUTE|SECOND|MONTH|YEAR|WEEK)$/i.exec(a[1]);
      let v,u;if(im){v=im[1];u=im[2];}else if(/^ADDDATE|SUBDATE$/.test(n)){v=a[1];u='DAY';}else return null;
      if(neg)v=/^\d+(\.\d+)?$/.test(v)?'-'+v:'-('+v+')';
      return dateAdd(a[0],v,u);},'DATE_ADD() → 대상 DB 날짜 더하기');
    if(from==='ms')C('DATEADD',a=>{if(a.length!==3)return null;const u=MSU[a[0].toLowerCase()];return u?dateAdd(a[2],a[1],u):null;},'DATEADD() → 대상 DB 날짜 더하기');
    if(from==='ora'||from==='my')C('LAST_DAY',a=>a.length!==1?null:to==='ms'?`EOMONTH(${a[0]})`:to==='pg'?`CAST(DATE_TRUNC(${str('month')}, ${a[0]}) + INTERVAL ${str('1 month - 1 day')} AS DATE)`:null,'LAST_DAY() → 월말');
    if(from==='ms')C('EOMONTH',a=>a.length!==1?null:to==='pg'?`CAST(DATE_TRUNC(${str('month')}, ${a[0]}) + INTERVAL ${str('1 month - 1 day')} AS DATE)`:`LAST_DAY(${a[0]})`,'EOMONTH() → 월말');
    if(from==='ora')C('MONTHS_BETWEEN',a=>{if(a.length!==2)return null;warn('MONTHS_BETWEEN은 소수점 개월까지 나오지만 바꾼 식은 정수 개월이에요');
      return {my:`TIMESTAMPDIFF(MONTH, ${a[1]}, ${a[0]})`,ms:`DATEDIFF(MONTH, ${a[1]}, ${a[0]})`,pg:`(EXTRACT(YEAR FROM AGE(${a[0]}, ${a[1]})) * 12 + EXTRACT(MONTH FROM AGE(${a[0]}, ${a[1]})))`}[to];},'MONTHS_BETWEEN() → 개월 차이');
    const dayDiff=(a,b)=>({ora:`(TRUNC(${b}) - TRUNC(${a}))`,my:`DATEDIFF(${b}, ${a})`,pg:`(CAST(${b} AS DATE) - CAST(${a} AS DATE))`,ms:`DATEDIFF(DAY, ${a}, ${b})`})[to];
    if(from==='my'){
      C('DATEDIFF',a=>a.length===2?dayDiff(a[1],a[0]):null,'DATEDIFF() → 일수 차이');
      C('TIMESTAMPDIFF',(a,n,inner)=>{if(a.length!==3)return null;const u=a[0].toUpperCase();if(u==='DAY')return dayDiff(a[1],a[2]);if(to==='ms')return `DATEDIFF(${u}, ${a[1]}, ${a[2]})`;return `TIMESTAMPDIFF(${inner})`+todo(`TIMESTAMPDIFF(${u})는 직접 바꾸세요`);},'TIMESTAMPDIFF() → 대상 DB');
    }
    if(from==='ms')C('DATEDIFF',(a,n,inner)=>{if(a.length!==3)return null;const u=MSU[a[0].toLowerCase()];if(u==='DAY')return dayDiff(a[1],a[2]);if(to==='my'&&u)return `TIMESTAMPDIFF(${u}, ${a[1]}, ${a[2]})`;if(to==='ora'&&u==='MONTH')return `TRUNC(MONTHS_BETWEEN(${a[2]}, ${a[1]}))`;return `DATEDIFF(${inner})`+todo('DATEDIFF 단위를 직접 바꾸세요');},'DATEDIFF() → 대상 DB');
    /* strings */
    if(to==='ms'&&from!=='ms')C('SUBSTR|SUBSTRING',a=>{if(a.length<2||a.length>3||/\bFROM\b/i.test(a[0]))return null;if(/^-/.test(a[1]))warn('음수 시작 위치 SUBSTR는 SQL Server에서 다르게 동작해요 (RIGHT() 사용)');return `SUBSTRING(${a[0]}, ${a[1]}, ${a[2]||'LEN('+a[0]+')'})`;},'SUBSTR() → SUBSTRING()');
    if(from==='ms'&&to==='ora')C('SUBSTRING',(a,n,inner)=>`SUBSTR(${inner})`,'SUBSTRING() → SUBSTR()');
    if(from==='ora'&&to!=='ora')s=s.replace(new RegExp(NB+'SUBSTR\\s*\\(([^()]*?),\\s*-','gi'),x=>{warn('음수 시작 위치 SUBSTR(x, -n)는 대상 DB에서 결과가 다를 수 있어요');return x;});
    const LS={ora:{LENGTH:'c',LENGTHB:'b'},my:{LENGTH:'b',CHAR_LENGTH:'c',CHARACTER_LENGTH:'c',OCTET_LENGTH:'b'},pg:{LENGTH:'c',CHAR_LENGTH:'c',OCTET_LENGTH:'b'},ms:{LEN:'c',DATALENGTH:'b'}}[from];
    const LT={c:{ora:'LENGTH',my:'CHAR_LENGTH',pg:'LENGTH',ms:'LEN'},b:{ora:'LENGTHB',my:'LENGTH',pg:'OCTET_LENGTH',ms:'DATALENGTH'}};
    C(Object.keys(LS).join('|'),(a,n,inner)=>{const t=LT[LS[n]][to];if(t===n)return null;if(LS[n]==='b')warn('바이트 길이 함수는 인코딩에 따라 값이 달라요 (한글 UTF-8은 3바이트)');return `${t}(${inner})`;},'문자열 길이 함수');
    const pos=(h,nd,p)=>{if(to==='ora')return `INSTR(${h}, ${nd}${p?', '+p:''})`;if(to==='my')return p?`LOCATE(${nd}, ${h}, ${p})`:`INSTR(${h}, ${nd})`;if(to==='ms')return `CHARINDEX(${nd}, ${h}${p?', '+p:''})`;return p?`STRPOS(${h}, ${nd})`+todo('시작 위치가 있는 검색은 STRPOS(SUBSTR(...))로 직접 바꾸세요'):`STRPOS(${h}, ${nd})`;};
    if(from==='ora'||from==='my')C('INSTR',(a,n,inner)=>{if(a.length===2)return to==='my'||to==='ora'?null:pos(a[0],a[1]);if(a.length===3&&!/^-/.test(a[2]))return pos(a[0],a[1],a[2]);if(to==='ora'||(to==='my'&&from==='my'))return null;return `INSTR(${inner})`+todo('INSTR 4번째 인자(n번째 위치)나 음수 위치는 직접 바꾸세요');},'INSTR() → 대상 DB 위치 찾기');
    if(from==='my')C('LOCATE',a=>a.length<2?null:pos(a[1],a[0],a[2]),'LOCATE() → 대상 DB 위치 찾기');
    if(from==='pg')C('STRPOS',a=>a.length===2?pos(a[0],a[1]):null,'STRPOS() → 대상 DB 위치 찾기');
    if(from==='ms')C('CHARINDEX',a=>a.length<2?null:pos(a[1],a[0],a[2]),'CHARINDEX() → 대상 DB 위치 찾기');
    if(to==='ms'&&from!=='ms'){
      C('LPAD',a=>a.length<2?null:`RIGHT(REPLICATE(${a[2]||str(' ')}, ${a[1]}) + ${a[0]}, ${a[1]})`,'LPAD() → RIGHT(REPLICATE())');
      C('RPAD',a=>a.length<2?null:`LEFT(${a[0]} + REPLICATE(${a[2]||str(' ')}, ${a[1]}), ${a[1]})`,'RPAD() → LEFT(REPLICATE())');
      C('CEIL',(a,n,inner)=>`CEILING(${inner})`,'CEIL() → CEILING()');
      C('MOD',a=>a.length===2?`(${a[0]} % ${a[1]})`:null,'MOD() → %');
    }
    if(from==='ms'&&to==='ora')C('CEILING',(a,n,inner)=>`CEIL(${inner})`,'CEILING() → CEIL()');
    const U={ora:'SYS_GUID',my:'UUID',pg:'GEN_RANDOM_UUID|UUID_GENERATE_V4',ms:'NEWID'}[from],UT={ora:'SYS_GUID()',my:'UUID()',pg:'gen_random_uuid()',ms:'NEWID()'}[to];
    C(U,a=>{if(from==='ora'||to==='ora')warn('SYS_GUID()는 하이픈 없는 32자 RAW, UUID는 하이픈 있는 36자예요. 컬럼 길이를 확인하세요');return UT;},'UUID 생성 함수');
    if(from==='ora'&&to!=='ora')C('TO_NUMBER',(a,n,inner)=>a.length===1?({my:`CAST(${a[0]} AS DECIMAL(38,10))`,pg:`CAST(${a[0]} AS NUMERIC)`,ms:`CAST(${a[0]} AS DECIMAL(38,10))`})[to]:`TO_NUMBER(${inner})`+todo('포맷 있는 TO_NUMBER는 직접 바꾸세요'),'TO_NUMBER() → CAST');
    /* string aggregation */
    const agg=(e,sep,ob,dist)=>{sep=sep||str(',');const d=dist?'DISTINCT ':'';
      return {ora:`LISTAGG(${d}${e}, ${sep}) WITHIN GROUP (ORDER BY ${ob||e})`,my:`GROUP_CONCAT(${d}${e}${ob?' ORDER BY '+ob:''} SEPARATOR ${sep})`,pg:`STRING_AGG(${d}${e}, ${sep}${ob?' ORDER BY '+ob:''})`,ms:`STRING_AGG(${e}, ${sep})${ob?' WITHIN GROUP (ORDER BY '+ob+')':''}`}[to];};
    const within=(s2,c)=>{const m=/^\s*WITHIN\s+GROUP\s*\(/i.exec(s2.slice(c+1));if(!m)return null;const o=c+1+m[0].length-1,c2=close(s2,o);if(c2<0)return null;return{ob:s2.slice(o+1,c2).replace(/^\s*ORDER\s+BY\s+/i,'').trim(),end:c2+1};};
    if(from==='ora')C('LISTAGG',(a,n,inner,s2,c)=>{const w=within(s2,c);const dm=/^DISTINCT\s+/i.exec(a[0]);const e=dm?a[0].slice(dm[0].length):a[0];return{text:agg(e,a[1]||str(''),w&&w.ob,!!dm),end:w?w.end:c+1};},'LISTAGG() → 대상 DB 문자열 합치기');
    if(from==='my')C('GROUP_CONCAT',(a,n,inner)=>{const m=/^\s*(DISTINCT\s+)?([\s\S]*?)(?:\s+ORDER\s+BY\s+([\s\S]*?))?(?:\s+SEPARATOR\s+(\d+))?\s*$/i.exec(inner);if(!m)return null;if(split(m[2]).length>1)warn('GROUP_CONCAT 안의 여러 식은 하나로 이어 붙여야 해요');return agg(m[2].trim(),m[4],m[3]&&m[3].trim(),!!m[1]);},'GROUP_CONCAT() → 대상 DB 문자열 합치기');
    if(from==='pg')C('STRING_AGG',a=>{if(a.length!==2)return null;const sp=a[1].split(/\s+ORDER\s+BY\s+/i);const dm=/^DISTINCT\s+/i.exec(a[0]);return agg(dm?a[0].slice(dm[0].length):a[0],sp[0].trim(),sp[1]&&sp[1].trim(),!!dm);},'STRING_AGG() → 대상 DB 문자열 합치기');
    if(from==='ms')C('STRING_AGG',(a,n,inner,s2,c)=>{if(a.length!==2)return null;const w=within(s2,c);return{text:agg(a[0],a[1],w&&w.ob,false),end:w?w.end:c+1};},'STRING_AGG() → 대상 DB 문자열 합치기');
    if(from==='ora'&&to!=='ora')C('REGEXP_LIKE',(a,n,inner)=>{if(to==='ms')return `REGEXP_LIKE(${inner})`+todo('SQL Server 2022 이전엔 정규식이 없어요. LIKE나 CLR로 바꾸세요');const ci=a[2]&&/i/.test(strVal(a[2])||'');return to==='my'?`${wrap(a[0])} REGEXP ${a[1]}`:`${wrap(a[0])} ${ci?'~*':'~'} ${a[1]}`;},'REGEXP_LIKE() → 정규식 연산자');
    if(from==='my'&&to==='ora')C('CONCAT',a=>a.length>=2?a.map(x=>/\s/.test(x)&&!simple(x)?'('+x+')':x).join(' || '):null,'CONCAT() → || 연결');
    return s;
  }

  function pgCasts(s){
    let g=0;
    for(;;){const i=s.indexOf('::');if(i<0||g++>300)break;
      const L=termBack(s,i);let j=i+2;while(/\s/.test(s[j]||''))j++;const T=parseTypeAt(s.slice(j));
      const c=T&&canon(T,from,opt,()=>{},sv);
      if(L<0||!c){s=s.slice(0,i)+''+s.slice(i+2);continue;}
      const rep=`CAST(${s.slice(L,i).trim()} AS ${castT(c)})`;s=s.slice(0,L)+rep+s.slice(j+T.len);chg(':: 형변환 → CAST()');
    }
    return s.replace(//g,()=>'::'+todo(':: 형변환을 CAST()로 직접 바꾸세요'));
  }
  function concatStep(s){
    if(!(from==='ora'||from==='pg'))return s;
    if(to==='pg'||to==='ora'){if(from==='ora'&&/\|\|/.test(s))NOTE.push("PostgreSQL에서 'a' || NULL은 NULL이에요 (Oracle은 'a'). NULL이 섞일 수 있으면 CONCAT()을 쓰세요.");return s;}
    let g=0,any=false;
    for(;;){const i=s.indexOf('||');if(i<0||g++>800)break;
      const L=termBack(s,i),ops=[];let ok=L>=0,p=i,end=-1;
      if(ok){ops.push(s.slice(L,i).trim());for(;;){const r=termFwd(s,p+2);if(r<0){ok=false;break;}ops.push(s.slice(p+2,r).trim());end=r;let q=r;while(q<s.length&&/\s/.test(s[q]))q++;if(s.startsWith('||',q)){p=q;continue;}break;}}
      if(!ok||ops.some(x=>!x)){s=s.slice(0,i)+''+s.slice(i+2);continue;}
      s=s.slice(0,L)+'CONCAT('+ops.join(', ')+')'+s.slice(end);chg('|| 문자열 연결 → CONCAT()');any=true;
    }
    if(any&&to==='my')warn('MySQL CONCAT()은 인자 하나라도 NULL이면 결과가 NULL이에요 (Oracle은 무시). 필요하면 IFNULL로 감싸세요');
    return s.replace(//g,()=>'||'+todo('|| 연결을 자동으로 못 바꿨어요. CONCAT()으로 직접 바꾸세요'));
  }
  function seqStep(s){
    const R=(q,next)=>{const pn=plain(q);chg(next?'시퀀스 다음 값 문법':'시퀀스 현재 값 문법');
      if(next)return {ora:`${q}.NEXTVAL`,my:`NEXTVAL(${q})`,pg:`nextval(${str(pn)})`,ms:`NEXT VALUE FOR ${q}`}[to];
      return {ora:`${q}.CURRVAL`,my:`LASTVAL(${q})`,pg:`currval(${str(pn)})`,ms:`(SELECT CAST(current_value AS BIGINT) FROM sys.sequences WHERE name = ${str(plain(lastName(q)))})`+todo('SQL Server엔 CURRVAL이 없어요. 세션 기준 값이 필요하면 변수에 담으세요')}[to];};
    if(from==='ora')s=s.replace(new RegExp(NB+'('+ID+'(?:\\s*\\.\\s*'+ID+')*?)\\s*\\.\\s*(NEXTVAL|CURRVAL)\\b','gi'),(m,q,k)=>R(q,/NEXT/i.test(k)));
    if(from==='my'){s=s.replace(new RegExp(NB+'(NEXTVAL|LASTVAL)\\s*\\(\\s*('+QN+')\\s*\\)','gi'),(m,k,q)=>R(q,/NEXT/i.test(k)));
      s=s.replace(new RegExp('\\b(NEXT|PREVIOUS)\\s+VALUE\\s+FOR\\s+('+QN+')','gi'),(m,k,q)=>R(q,/NEXT/i.test(k)));}
    if(from==='pg')s=s.replace(new RegExp(NB+'(NEXTVAL|CURRVAL)\\s*\\(\\s*(\\uE000\\d+\\uE001)\\s*(?:::\\s*REGCLASS\\s*)?\\)','gi'),(m,k,ph)=>{const v=strVal(ph);return v==null?m:R(v,/NEXT/i.test(k));});
    if(from==='ms')s=s.replace(new RegExp('\\bNEXT\\s+VALUE\\s+FOR\\s+('+QN+')','gi'),(m,q)=>R(q,true));
    return s;
  }
  function pageStep(s){
    const hasOrderAfter=(a,b)=>/\bORDER\s+BY\b/i.test(depth0(s.slice(a,b)));
    const addLimit=(at,lim)=>{
      if(to==='ms'){const sp=selectBack(s,at);if(sp<0)return false;let ins=sp;const dm=/^\s+DISTINCT\b/i.exec(s.slice(sp));if(dm)ins+=dm[0].length;s=s.slice(0,ins)+` TOP (${lim})`+s.slice(ins);return true;}
      const e=backTrail(s,stmtEnd(s,at));s=s.slice(0,e)+(to==='ora'?` FETCH FIRST ${lim} ROWS ONLY`:` LIMIT ${lim}`)+s.slice(e);return true;};
    if(from==='ora'){
      const re=new RegExp('\\b(WHERE|AND)\\s+ROWNUM\\s*(<=|<|=|&lt;=|&lt;)\\s*'+NV+'(\\s+AND\\b)?','i');let m,g=0;
      while((m=re.exec(s))&&g++<60){
        const [all,kw,op0,n,andA]=m,op=op0.replace('&lt;','<');
        const lim=op==='<'?(/^\d+$/.test(n)?String(n-1):`${n} - 1`):op==='='?(n==='1'?'1':null):n;
        if(lim==null){s=s.slice(0,m.index)+all.replace(/ROWNUM/i,'')+s.slice(m.index+all.length);continue;}
        let rep=/WHERE/i.test(kw)?(andA?'WHERE':''):(andA?'AND':'');
        if(/WHERE/i.test(kw)&&!andA){const nx=s.slice(m.index+all.length);if(/^\s*\d+/.test(nx)&&/^\s*(\d+)/.exec(nx)&&P[+/^\s*(\d+)/.exec(nx)[1]].type==='tag')rep='WHERE 1=1';}
        let pre=s.slice(0,m.index),post=s.slice(m.index+all.length);
        if(!rep){const ls=pre.lastIndexOf('\n');if(/^[ \t]*$/.test(pre.slice(ls+1))&&/^[ \t]*(\n|$)/.test(post)){pre=pre.slice(0,Math.max(0,ls));post=post.replace(/^[ \t]*/,'');}}
        s=pre+rep+post;const at=pre.length;
        const e=stmtEnd(s,at);
        if(hasOrderAfter(at,e))warn('Oracle ROWNUM은 ORDER BY 전에 잘리지만 LIMIT은 정렬 후에 잘려요. 대개 원래 의도대로 바뀌지만 결과를 확인하세요');
        if(addLimit(at,lim))chg('ROWNUM 조건 → '+(to==='ms'?'TOP':'LIMIT'));
      }
      s=s.replace(//g,'ROWNUM');
      s=s.replace(/\bROWNUM\b/gi,()=>{chg('ROWNUM 컬럼 → ROW_NUMBER()');return (to==='ms'?'ROW_NUMBER() OVER (ORDER BY (SELECT NULL))':'ROW_NUMBER() OVER ()')+todo('ROWNUM 페이징은 LIMIT #{size} OFFSET #{start} 한 줄로 단순화하는 게 좋아요');});
    }
    if(from==='my'||from==='pg'){
      const re=new RegExp('\\bLIMIT\\s+'+NV+'(?:\\s*,\\s*'+NV+'|\\s+OFFSET\\s+'+NV+')?','gi');let m,out=[];
      while((m=re.exec(s)))out.push(m);
      for(let k=out.length-1;k>=0;k--){m=out[k];let lim,off;if(m[2]){off=m[1];lim=m[2];}else{lim=m[1];off=m[3];}
        if(to==='pg'||to==='my'){if(m[2]){s=s.slice(0,m.index)+`LIMIT ${lim} OFFSET ${off}`+s.slice(m.index+m[0].length);chg('LIMIT a, b → LIMIT b OFFSET a');}continue;}
        if(!off&&to==='ms'){s=s.slice(0,m.index)+s.slice(m.index+m[0].length);if(addLimit(m.index,lim))chg('LIMIT → TOP');continue;}
        let rep=off?`OFFSET ${off} ROWS FETCH NEXT ${lim} ROWS ONLY`:`FETCH FIRST ${lim} ROWS ONLY`;
        if(to==='ms'){const sp=selectBack(s,m.index);if(sp>=0&&!/\bORDER\s+BY\b/i.test(depth0(s.slice(sp,m.index))))rep='ORDER BY (SELECT NULL) '+rep;}
        s=s.slice(0,m.index)+rep+s.slice(m.index+m[0].length);chg('LIMIT → OFFSET / FETCH');
        if(to==='ora')warn('FETCH FIRST / OFFSET 문법은 Oracle 12c 이상이에요. Tibero는 버전을 확인하고, 안 되면 ROWNUM 서브쿼리로 바꾸세요');
      }
    }
    if(from==='ms'&&to!=='ms'){
      const re=/\bSELECT(\s+DISTINCT)?\s+TOP\s*(?:\(\s*([^()]+?)\s*\)|(\d+))(\s+PERCENT)?(\s+WITH\s+TIES)?/i;let m,g=0;
      while((m=re.exec(s))&&g++<60){const lim=m[2]||m[3];
        s=s.slice(0,m.index)+'SELECT'+(m[1]||'')+s.slice(m.index+m[0].length);
        if(m[4]||m[5]){s=s.slice(0,m.index+6)+todo('TOP PERCENT / WITH TIES는 직접 바꾸세요')+s.slice(m.index+6);continue;}
        const e=backTrail(s,stmtEnd(s,m.index+6));s=s.slice(0,e)+(to==='ora'?`\n FETCH FIRST ${lim} ROWS ONLY`:`\n LIMIT ${lim}`)+s.slice(e);chg('TOP → '+(to==='ora'?'FETCH FIRST':'LIMIT'));}
    }
    if(from!=='my'&&from!=='pg'&&(to==='my'||to==='pg')){
      s=s.replace(new RegExp('\\bOFFSET\\s+'+NV+'\\s+ROWS?\\s+FETCH\\s+(?:NEXT|FIRST)\\s+'+NV+'\\s+ROWS?\\s+ONLY','gi'),(m,a,b)=>{chg('OFFSET/FETCH → LIMIT');return `LIMIT ${b} OFFSET ${a}`;});
      s=s.replace(new RegExp('\\bFETCH\\s+(?:NEXT|FIRST)\\s+'+NV+'\\s+ROWS?\\s+ONLY','gi'),(m,a)=>{chg('FETCH FIRST → LIMIT');return `LIMIT ${a}`;});
      if(from==='ms')s=s.replace(/\bORDER\s+BY\s+\(\s*SELECT\s+NULL\s*\)\s*(?=LIMIT\b)/gi,'');
    }
    return s;
  }
  function dualStep(s){
    if(from==='ora'&&(to==='pg'||to==='ms'))s=s.replace(/\s+FROM\s+DUAL\b/gi,()=>{chg('FROM DUAL 제거');return '';});
    if(to==='ora'&&from!=='ora'){
      const idx=[];let d=0;for(let i=0;i<s.length;i++){const c=s[i];if(c==='(')d++;else if(c===')')d--;else if(c===';'&&!d)idx.push(i);}
      idx.push(s.length);let st=0;const segs=[];for(const e of idx){segs.push([st,e]);st=e+1;}
      for(let k=segs.length-1;k>=0;k--){const [a,b]=segs[k],z=depth0(s.slice(a,b).replace(PHG,' '));
        if(/^\s*SELECT\b/i.test(z)&&!/\bFROM\b/i.test(z)){const e=backTrail(s,b);s=s.slice(0,e)+' FROM DUAL'+s.slice(e);chg('FROM DUAL 추가');}}
    }
    return s;
  }
  function setOps(s){
    if(from==='ora'&&to!=='ora')s=s.replace(/\bMINUS\b/gi,()=>{chg('MINUS → EXCEPT');if(to==='my')warn('EXCEPT는 MariaDB 10.3 / MySQL 8.0.31 이상이에요');return 'EXCEPT';});
    if(to==='ora'&&from!=='ora')s=s.replace(/\bEXCEPT\b/gi,()=>{chg('EXCEPT → MINUS');return 'MINUS';});
    return s;
  }
  function markers(s){
    if(from==='ora'&&to!=='ora'){
      s=s.replace(/\(\+\)/g,()=>'(+)'+todo('(+) 외부 조인은 LEFT/RIGHT JOIN으로 다시 써야 해요'));
      s=s.replace(/\bCONNECT\s+BY\b/gi,x=>todo(to==='ms'?'CONNECT BY 계층 쿼리는 재귀 CTE(WITH)로 바꾸세요':'CONNECT BY 계층 쿼리는 WITH RECURSIVE로 바꾸세요').trim()+' '+x);
      s=s.replace(/(?<![\w$#.])ROWID\b/gi,x=>x+todo('ROWID는 대상 DB에 없어요. PK로 바꾸세요'));
      if(/\b\w*(DT|DATE|DTM|_AT)\s*[+-]\s*\d/i.test(s))warn('날짜 컬럼 ± 숫자 연산(예: REG_DT + 1)은 자동으로 못 바꿔요. INTERVAL 문법으로 바꾸세요');
    }
    if(to==='my'&&from!=='my')s=s.replace(/\bMERGE\s+INTO\b/gi,x=>todo('MERGE는 INSERT ... ON DUPLICATE KEY UPDATE로 바꾸세요').trim()+' '+x);
    if(to==='pg'&&from!=='pg'&&/\bMERGE\s+INTO\b/i.test(s))warn('MERGE는 PostgreSQL 15 이상이에요. 아니면 INSERT ... ON CONFLICT로 바꾸세요');
    if(from==='my'&&to!=='my'){
      s=s.replace(/\bON\s+DUPLICATE\s+KEY\s+UPDATE\b/gi,x=>todo(to==='pg'?'ON CONFLICT (키) DO UPDATE SET ... 로 바꾸세요':'MERGE 문으로 바꾸세요').trim()+' '+x);
      s=s.replace(/\bINSERT\s+IGNORE\b/gi,x=>todo('INSERT IGNORE는 대상 DB에 없어요').trim()+' '+x);
      s=s.replace(/\bREPLACE\s+INTO\b/gi,x=>todo('REPLACE INTO는 대상 DB에 없어요. MERGE/UPSERT로 바꾸세요').trim()+' '+x);
      if(/\bGROUP\s+BY\b/i.test(s))NOTE.push('MySQL의 느슨한 GROUP BY(SELECT에만 있는 컬럼)에 기대던 쿼리는 대상 DB에서 에러가 나요.');
    }
    s=s.replace(/\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:PROCEDURE|FUNCTION|PACKAGE|TRIGGER)\b/gi,x=>todo('프로시저·함수·트리거 본문은 직접 옮겨야 해요').trim()+'\n'+x);
    if(to==='ora'&&from!=='ora')s=s.replace(/\bDROP\s+TABLE\s+IF\s+EXISTS\b/gi,x=>todo('Oracle 23ai 이전엔 IF EXISTS가 없어요').trim()+' '+x);
    if(to==='ms')s=s.replace(/\bCREATE\s+OR\s+REPLACE\s+VIEW\b/gi,()=>{chg('CREATE OR REPLACE VIEW → CREATE OR ALTER VIEW');return 'CREATE OR ALTER VIEW';});
    if(from==='ms'){s=s.replace(/\s+WITH\s*\(\s*NOLOCK\s*\)/gi,()=>{chg('WITH (NOLOCK) 힌트 제거');return '';});s=s.replace(/\bGO\s*$/gim,()=>{chg('GO 배치 구분자 제거');return '';});}
    return s;
  }

  let s=protect(src);
  s=ddl(s);s=nowStep(s);s=funcs(s);
  if(from==='pg')s=pgCasts(s);s=concatStep(s);s=seqStep(s);s=pageStep(s);s=dualStep(s);s=setOps(s);s=markers(s);
  let out=restore(s).replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n');
  if(from==='ora')NOTE.push("Oracle은 빈 문자열('')을 NULL로 취급해요. 대상 DB에선 ''와 NULL이 달라서 = '' / IS NULL 조건과 기존 데이터를 같이 확인하세요.");
  if(from==='ora'&&to==='my')NOTE.push("MariaDB는 SET SQL_MODE='ORACLE'로 NVL, DECODE, || 연결 같은 Oracle 문법 일부를 그대로 받아요. 이 도구는 기본 모드 기준으로 바꿔요.");
  if(to==='my')NOTE.push('Linux의 MariaDB는 기본적으로 테이블명 대소문자를 구분해요 (lower_case_table_names 확인).');
  if(to==='pg'&&opt.unquote)NOTE.push('PostgreSQL은 따옴표 없는 이름을 소문자로 바꿔 저장해요.');
  if(to==='ms'&&opt.msN)NOTE.push('한글 문자열은 NVARCHAR로 만들고, 리터럴에는 N\'...\'을 붙이는 게 안전해요.');
  return{out,changes:[...CH].sort((a,b)=>b[1]-a[1]),warns:[...WR],notes:NOTE};
}

const SAMPLES={
  ora:['VARCHAR2(100 BYTE)','VARCHAR2(4000)','NVARCHAR2(50)','CHAR(1)','NUMBER','NUMBER(1)','NUMBER(5)','NUMBER(10)','NUMBER(19)','NUMBER(15,2)','FLOAT','DATE','TIMESTAMP(6)','TIMESTAMP WITH TIME ZONE','CLOB','BLOB','RAW(16)'],
  my:['VARCHAR(100)','CHAR(1)','TINYINT(1)','INT','INT UNSIGNED','BIGINT','DECIMAL(15,2)','DOUBLE','DATE','DATETIME','DATETIME(6)','TIMESTAMP','TEXT','LONGTEXT','LONGBLOB','JSON',"ENUM('Y','N')"],
  pg:['VARCHAR(100)','TEXT','SMALLINT','INTEGER','BIGINT','SERIAL','BIGSERIAL','NUMERIC(15,2)','NUMERIC','DOUBLE PRECISION','BOOLEAN','DATE','TIMESTAMP','TIMESTAMPTZ','BYTEA','JSONB','UUID'],
  ms:['NVARCHAR(100)','NVARCHAR(MAX)','VARCHAR(50)','CHAR(1)','BIT','TINYINT','INT','BIGINT','DECIMAL(15,2)','MONEY','FLOAT','DATE','DATETIME','DATETIME2(7)','DATETIMEOFFSET','VARBINARY(MAX)','UNIQUEIDENTIFIER']
};
function typeRows(from,to,o){
  const opt=Object.assign({intNumber:true,msN:true},o||{});
  return SAMPLES[from].map(t=>{
    const W=[],w=x=>{if(!W.includes(x))W.push(x);},T=parseTypeAt(t);
    if(from===to)return[t,t,''];
    const c=T&&canon(T,from,opt,w,x=>x.replace(/^'|'$/g,''));
    let out=c?render(c,to,opt,w):t;
    if(c&&c.ident)out+=IDENT[to];
    return[t,out,W.join(' ')];
  });
}
/* ---------- Excel table definition → DDL ---------- */
const SYN={
  table:['테이블ID','테이블영문명','테이블물리명','물리테이블명','TABLE_NAME','TABLE_ID','테이블명','테이블','TABLE','엔티티물리명'],
  tcmt:['테이블한글명','테이블논리명','논리테이블명','테이블설명','테이블코멘트','TABLE_COMMENT','TABLE_COMMENTS','엔티티명'],
  col:['컬럼ID','칼럼ID','컬럼영문명','칼럼영문명','컬럼물리명','칼럼물리명','물리컬럼명','물리명','영문명','속성ID','COLUMN_NAME','컬럼명','칼럼명','필드명','COLUMN'],
  ccmt:['컬럼한글명','칼럼한글명','컬럼논리명','칼럼논리명','논리컬럼명','논리명','한글명','속성명','컬럼설명','칼럼설명','COMMENTS','COLUMN_COMMENT','COMMENT','설명','컬럼명','칼럼명','비고'],
  type:['데이터타입','데이타타입','데이터유형','데이터형','DATA_TYPE','DATATYPE','타입','TYPE','자료형','도메인타입'],
  len:['길이','DATA_LENGTH','LENGTH','LEN','크기','SIZE','자리수','자릿수','CHAR_LENGTH'],
  prec:['DATA_PRECISION','PRECISION','정밀도'],
  scale:['소수','소수점','소수자리','소수점자리','DATA_SCALE','SCALE'],
  nn:['NOT NULL','NOTNULL','필수','필수여부','NN'],
  nul:['NULL','NULL여부','NULL허용','NULL가능','널','널허용','널여부','NULLABLE'],
  pk:['PK','PK여부','기본키','KEY','키','PRIMARY KEY'],
  def:['기본값','디폴트','DEFAULT','DATA_DEFAULT','초기값','DEFAULT값'],
  ai:['자동증가','AUTO_INCREMENT','IDENTITY','AI']
};
const FIELDS=['table','tcmt','col','ccmt','type','len','prec','scale','nn','nul','pk','def','ai'];
const FLABEL={table:'테이블명',tcmt:'테이블 설명',col:'컬럼명',ccmt:'컬럼 설명',type:'데이터타입',len:'길이',prec:'정밀도',scale:'소수',nn:'NOT NULL 표시',nul:'NULL 허용',pk:'PK',def:'기본값',ai:'자동증가'};
const nh=h=>String(h??'').replace(/[\s_()\[\]\.]/g,'').toUpperCase();
const NSYN={};for(const f in SYN)NSYN[f]=SYN[f].map(nh);
const ALLSYN=new Set(Object.values(NSYN).flat());
const HAN=/[가-힣]/;
function parseGrid(t){
  const d=t.includes('\t')||!/,/.test(t.split('\n')[0])?'\t':',';
  const rows=[];let row=[],cell='',q=false,i=0,start=true;
  while(i<t.length){const c=t[i];
    if(q){if(c==='"'){if(t[i+1]==='"'){cell+='"';i+=2;continue;}q=false;i++;continue;}cell+=c;i++;continue;}
    if(c==='"'&&start){q=true;start=false;i++;continue;}
    if(c===d){row.push(cell);cell='';start=true;i++;continue;}
    if(c==='\r'){i++;continue;}
    if(c==='\n'){row.push(cell);rows.push(row);row=[];cell='';start=true;i++;continue;}
    cell+=c;start=false;i++;}
  if(cell||row.length){row.push(cell);rows.push(row);}
  return rows.map(r=>r.map(x=>String(x).trim()));
}
function isHeader(r){const ns=r.map(nh);return ns.some(x=>NSYN.type.includes(x))&&ns.some(x=>NSYN.col.includes(x)||NSYN.ccmt.includes(x))&&ns.filter(x=>ALLSYN.has(x)).length>=3;}
function assign(r){
  const ns=r.map(nh),used=new Set(),m={};
  for(const f of ['table','col','type','ccmt','tcmt','len','prec','scale','nn','nul','pk','def','ai'])
    for(const sy of NSYN[f]){const i=ns.findIndex((x,k)=>x===sy&&!used.has(k));if(i>=0){m[f]=i;used.add(i);break;}}
  return m;
}
function labelVal(r,syn){
  for(let i=0;i<r.length;i++){
    const cm=/^(.+?)\s*[:：]\s*(.+)$/.exec(r[i]);if(cm&&syn.includes(nh(cm[1])))return cm[2].trim();
    if(syn.includes(nh(r[i])))for(let j=i+1;j<r.length;j++)if(r[j])return r[j];
  }
  return null;
}
function splitSheet(n){if(!n||/^(sheet|시트)\s*\d*$/i.test(n.trim()))return null;const m=/^\s*([A-Za-z_][\w$#.]*)\s*(?:[(\[（]\s*(.*?)\s*[)\]）])?\s*(.*)$/.exec(n);if(!m)return null;return{name:m[1],cmt:(m[2]||m[3]||'').replace(/^[-_:\s]+/,'')||null};}
function genDDL(text,from,to,o,manual){
  const opt=Object.assign({intNumber:true,myOpts:true,msN:true,lower:false,sheetName:true},o||{});
  const CH=new Map(),WR=new Map();const chg=(k,n=1)=>CH.set(k,(CH.get(k)||0)+n);const warn=k=>WR.set(k,(WR.get(k)||0)+1);
  const rows=parseGrid(text||'');
  const hs=[];rows.forEach((r,i)=>{if(isHeader(r))hs.push(i);});
  const res=(out,info)=>({out,changes:[...CH],warns:[...WR],notes:[],info});
  if(!text||!text.trim())return res('',{});
  if(!hs.length){warn('헤더 행(컬럼명, 데이터타입 같은 제목 줄)을 못 찾았어요. 엑셀의 제목 줄까지 같이 붙여넣으세요');return res('',{});}
  const head=rows[hs[0]],sig=head.join('|');
  let m=manual&&manual.sig===sig?Object.assign({},manual.map):assign(head);
  const has=f=>m[f]!=null&&m[f]!==''&&m[f]>=0;
  const v=(r,f)=>has(f)?String(r[m[f]]??'').trim():'';
  const tables=new Map();
  let sheet=null;
  for(let k=0;k<hs.length;k++){
    const h=hs[k],end=k+1<hs.length?hs[k+1]:rows.length,from0=k?hs[k-1]+1:0;
    let bt=null,bc=null;
    for(let i=h-1;i>=from0;i--){const r=rows[i];if(r[0]==='#SHEET'){sheet=r[1];break;}
      if(bt==null){const x=labelVal(r,NSYN.table);if(x)bt=x;}if(bc==null){const x=labelVal(r,NSYN.tcmt);if(x)bc=x;}}
    for(let i=from0;i<h;i++)if(rows[i][0]==='#SHEET')sheet=rows[i][1];
    if(bt&&bc&&HAN.test(bt)&&!HAN.test(bc)){const t=bt;bt=bc;bc=t;}
    let lastT=null;
    for(let i=h+1;i<end;i++){
      const r=rows[i];if(r[0]==='#SHEET'||labelVal(r,NSYN.table))continue;
      const name=v(r,'col'),ty=v(r,'type');if(!name||!ty)continue;
      const sp=opt.sheetName?splitSheet(sheet):null;
      let tn=has('table')?(v(r,'table')||lastT):((sp&&sp.name)||bt||sheet||'TABLE_'+(k+1));lastT=tn;if(!tn)continue;
      const bcm=bc||(sp&&sp.cmt)||(sp&&bt&&bt!==sp.name?bt:null);
      if(!tables.has(tn))tables.set(tn,{cmt:has('table')?(v(r,'tcmt')||null):bcm,cols:[]});
      const t=tables.get(tn);if(!t.cmt&&has('tcmt'))t.cmt=v(r,'tcmt')||null;
      t.cols.push({name,ty,len:v(r,'len'),prec:v(r,'prec'),scale:v(r,'scale'),nn:v(r,'nn'),nul:v(r,'nul'),pk:v(r,'pk'),def:v(r,'def'),ai:v(r,'ai'),cmt:v(r,'ccmt')});
    }
  }
  const all=[...tables.values()].flatMap(t=>t.cols);
  if(!manual||manual.sig!==sig){
    const hanC=all.filter(c=>HAN.test(c.name)).length,asciiCm=all.filter(c=>c.cmt&&/^[A-Za-z_][\w$#]*$/.test(c.cmt)).length;
    if(all.length&&hanC>all.length/2&&asciiCm>all.length/2){const t=m.col;m.col=m.ccmt;m.ccmt=t;for(const c of all){const x=c.name;c.name=c.cmt;c.cmt=x;}chg('컬럼명/설명 열 자리 바꿈 (한글이 이름 열에 있었음)');}
  }
  const mark=x=>/^(Y|YES|O|V|●|○|◎|✓|✔|1|TRUE|PK|NN|NOT\s*NULL|필수)$/i.test(x);
  const q=n=>{const x=opt.lower?n.toLowerCase():n;if(/^[A-Za-z_][A-Za-z0-9_$#]*$/.test(x)&&!RES.has(x.toUpperCase()))return x;warn('이름에 공백·한글·예약어가 있어서 따옴표로 감쌌어요');return to==='my'?'`'+x+'`':to==='ms'?'['+x+']':'"'+x+'"';};
  const lit=x=>"'"+(to==='my'?x.replace(/\\/g,'\\\\'):x).replace(/'/g,"''")+"'";
  const NUMT=/^(NUMBER|NUMERIC|DECIMAL|DEC)$/,LENT=/^(VARCHAR2|VARCHAR|NVARCHAR2|NVARCHAR|CHAR|NCHAR|RAW|VARBINARY|BINARY|CHARACTER VARYING|CHARACTER|BIT)$/;
  const FN=/^(NULL|SYSDATE|SYSTIMESTAMP|CURRENT_TIMESTAMP|CURRENT_DATE|LOCALTIMESTAMP|USER|TRUE|FALSE)$/i;
  const out=[];let nT=0,nC=0,nPK=0,nTy=0,nCm=0;
  const W=x=>warn(x);
  for(const [tn,t] of tables){
    nT++;const lines=[],pks=[],cm=[];const seen=new Set();
    for(const c of t.cols){
      nC++;if(seen.has(c.name.toUpperCase()))warn(`${tn}.${c.name} 컬럼이 중복돼요`);seen.add(c.name.toUpperCase());
      let ty=c.ty.toUpperCase().replace(/\s+/g,' ');
      if(!/\(/.test(ty)){
        if(NUMT.test(ty)){const p=has('prec')?c.prec:c.len;if(p)ty+=/,/.test(p)?`(${p.replace(/\s/g,'')})`:c.scale&&c.scale!=='0'?`(${p},${c.scale})`:`(${p})`;}
        else if(LENT.test(ty)&&c.len)ty+=`(${c.len})`;
      }
      let out_t=ty;
      if(from!==to){const T=parseTypeAt(ty),cc=T&&canon(T,from,opt,W,x=>x);
        if(cc){if(cc.ident)c.ai='Y';if(c.ai&&/^(Y|YES|O|V|1|TRUE)$/i.test(c.ai)&&cc.k==='decimal'&&cc.p<=20&&!cc.s)cc.k='bigint';out_t=render(cc,to,opt,W)||ty;c.bool=cc.k==='bool';}else warn(`알 수 없는 타입 ${c.ty}은 그대로 뒀어요`);
        if(out_t.replace(/\s/g,'')!==ty.replace(/\s/g,''))nTy++;}
      const isPk=c.pk&&(mark(c.pk)||/^\d+$/.test(c.pk));
      if(isPk)pks.push([c.name,/^\d+$/.test(c.pk)?+c.pk:999]);
      const nn=isPk||(c.nn&&mark(c.nn))||(c.nul&&/^(N|NO|NOT\s*NULL|X|NN|FALSE|0)$/i.test(c.nul));
      let d=c.def;
      if(d){const isStr=/CHAR|TEXT|CLOB|STRING/.test(ty);if(!/^'.*'$/.test(d)&&(isStr||!/^-?\d+(\.\d+)?$/.test(d))&&!FN.test(d)&&!/^[A-Za-z_][\w.]*\s*\(.*\)$/.test(d))d=lit(d);
        if(from!==to)d=convert('DEFAULT '+d,from,to,{todo:false}).out.replace(/^DEFAULT\s+/i,'');
        if((to==='ora'||to==='ms')&&/^(TRUE|FALSE)$/i.test(d))d=/TRUE/i.test(d)?'1':'0';
        if(to==='pg'&&c.bool&&/^'?[01]'?$/.test(d))d=/1/.test(d)?'TRUE':'FALSE';}
      const ai=c.ai&&mark(c.ai);
      if(ai&&!isPk)warn(`${tn}.${c.name} 자동증가 컬럼이 PK가 아니에요`);
      let line=`  ${q(c.name)} ${out_t}${ai?IDENT[to]:''}${d?' DEFAULT '+d:''}${nn?' NOT NULL':''}`;
      if(c.cmt){nCm++;if(to==='my')line+=' COMMENT '+lit(c.cmt);else cm.push([c.name,c.cmt]);}
      lines.push(line);
    }
    if(pks.length){nPK++;pks.sort((a,b)=>a[1]-b[1]);lines.push(`  CONSTRAINT ${q('PK_'+tn)} PRIMARY KEY (${pks.map(p=>q(p[0])).join(', ')})`);}
    else warn(`${tn} 테이블에 PK가 없어요`);
    let tail='';
    if(to==='my')tail=(opt.myOpts?' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4':'')+(t.cmt?' COMMENT='+lit(t.cmt):'');
    let sql=`CREATE TABLE ${q(tn)} (\n${lines.join(',\n')}\n)${tail};`;
    if(to==='ora'||to==='pg'){if(t.cmt)sql+=`\nCOMMENT ON TABLE ${q(tn)} IS ${lit(t.cmt)};`;for(const [n,x] of cm)sql+=`\nCOMMENT ON COLUMN ${q(tn)}.${q(n)} IS ${lit(x)};`;}
    if(to==='ms'){const e=(x,col)=>`\nEXEC sp_addextendedproperty 'MS_Description', N${lit(x)}, 'SCHEMA', 'dbo', 'TABLE', ${lit(opt.lower?tn.toLowerCase():tn)}${col?`, 'COLUMN', ${lit(opt.lower?col.toLowerCase():col)}`:''};`;if(t.cmt)sql+=e(t.cmt);for(const [n,x] of cm)sql+=e(x,n);}
    out.push(sql);
  }
  if(!nT)warn('헤더는 찾았지만 컬럼 행을 못 읽었어요. 컬럼명·데이터타입 열이 맞게 잡혔는지 아래에서 확인하세요');
  chg('테이블 생성',nT);chg('컬럼',nC);if(nPK)chg('PK 제약조건',nPK);if(nTy)chg('컬럼 타입 변환',nTy);if(nCm)chg('컬럼 주석',nCm);
  const SIG={ora:/^(VARCHAR2|NVARCHAR2|NUMBER|CLOB|NCLOB|RAW|LONG|BINARY_FLOAT|BINARY_DOUBLE|XMLTYPE)\b/,my:/^(TINYINT|MEDIUMINT|LONGTEXT|MEDIUMTEXT|TINYTEXT|LONGBLOB|MEDIUMBLOB|ENUM|YEAR)\b/,pg:/^(SERIAL|BIGSERIAL|BYTEA|JSONB|TIMESTAMPTZ|INT2|INT4|INT8|FLOAT8|CHARACTER VARYING|DOUBLE PRECISION)\b/,ms:/^(NVARCHAR|DATETIME2|DATETIMEOFFSET|UNIQUEIDENTIFIER|MONEY|SMALLMONEY|IMAGE|NTEXT|BIT|SMALLDATETIME)\b/};
  const score={ora:0,my:0,pg:0,ms:0};for(const c of all){const u=c.ty.toUpperCase().trim();for(const k in SIG)if(SIG[k].test(u))score[k]++;}
  const best=Object.keys(score).sort((a,b)=>score[b]-score[a])[0];
  const guess=score[best]>0&&best!==from&&score[best]>score[from]?best:null;
  if(guess)warn(`정의서 타입(${[...new Set(all.map(c=>c.ty.toUpperCase().replace(/\(.*$/,'').trim()).filter(t=>SIG[guess].test(t)))].slice(0,3).join(', ')})이 ${NAMES[guess]} 타입으로 보여요. 출발 DB를 ${NAMES[guess]}로 바꾸면 더 정확해요`);
  const r=res(out.join('\n\n')+(out.length?'\n':''),{headers:head,map:m,sig,tables:nT,cols:nC,guess});
  r.changes=r.changes.filter(c=>c[1]>0);return r;
}

/* ---------- 정의서 탭용: 타입 하나 변환, 엑셀 정의서 → 테이블 목록 ---------- */
function convType(t,from,to,o){
  const opt=Object.assign({intNumber:true,msN:true,myOpts:true},o||{});
  const W=[],w=x=>{if(!W.includes(x))W.push(x);};
  const ty=String(t||'').trim().toUpperCase().replace(/\s+/g,' ');
  if(!ty||from===to)return[ty,''];
  const T=parseTypeAt(ty),c=T&&canon(T,from,opt,w,x=>x.replace(/^'|'$/g,''));
  if(!c)return[ty,'알 수 없는 타입이라 그대로 뒀어요'];
  let out=render(c,to,opt,w)||ty;if(c.ident)out+=IDENT[to];
  return[out,W.join(' ')];
}
function readDefinition(text){
  const rows=parseGrid(text||'');const hs=[];rows.forEach((r,i)=>{if(isHeader(r))hs.push(i);});
  if(!hs.length)return{tables:[],error:'헤더 행(컬럼명, 데이터타입 같은 제목 줄)을 못 찾았어요'};
  const out=new Map();let sheet=null;
  for(let k=0;k<hs.length;k++){
    const h=hs[k],end=k+1<hs.length?hs[k+1]:rows.length,from0=k?hs[k-1]+1:0;
    const m=assign(rows[h]);const has=f=>m[f]!=null&&m[f]>=0;const v=(r,f)=>has(f)?String(r[m[f]]??'').trim():'';
    let bt=null,bc=null;
    for(let i=h-1;i>=from0;i--){const r=rows[i];if(r[0]==='#SHEET'){sheet=r[1];break;}
      if(bt==null){const x=labelVal(r,NSYN.table);if(x)bt=x;}if(bc==null){const x=labelVal(r,NSYN.tcmt);if(x)bc=x;}}
    for(let i=from0;i<h;i++)if(rows[i][0]==='#SHEET')sheet=rows[i][1];
    if(bt&&bc&&HAN.test(bt)&&!HAN.test(bc)){const t=bt;bt=bc;bc=t;}
    let lastT=null;
    for(let i=h+1;i<end;i++){
      const r=rows[i];if(r[0]==='#SHEET'||labelVal(r,NSYN.table))continue;
      const name=v(r,'col'),ty=v(r,'type');if(!name||!ty)continue;
      const sp=splitSheet(sheet);
      let tn=has('table')?(v(r,'table')||lastT):((sp&&sp.name)||bt||sheet||'TABLE_'+(k+1));lastT=tn;if(!tn)continue;
      if(!out.has(tn))out.set(tn,{name:tn,comment:has('table')?(v(r,'tcmt')||''):(bc||(sp&&sp.cmt)||(sp&&bt&&bt!==sp.name?bt:'')||''),columns:[]});
      const t=out.get(tn);if(!t.comment&&has('tcmt'))t.comment=v(r,'tcmt');
      let base=ty.toUpperCase().replace(/\s+/g,' '),len=v(r,'len')||v(r,'prec'),scale=v(r,'scale');
      const pm=/^([A-Z][A-Z0-9_ ]*?)\s*\(\s*([0-9A-Z]+)\s*(?:,\s*(\d+))?\s*(?:BYTE|CHAR)?\s*\)$/.exec(base);
      if(pm){base=pm[1].trim();if(!len)len=pm[2];if(!scale&&pm[3])scale=pm[3];}
      if(/,/.test(len)){const a=len.split(',');len=a[0].trim();if(!scale)scale=(a[1]||'').trim();}
      const mark=x=>/^(Y|YES|O|V|●|○|◎|✓|✔|1|TRUE|PK|NN|NOT\s*NULL|필수)$/i.test(x);
      const pkv=v(r,'pk'),isPk=!!pkv&&(mark(pkv)||/^\d+$/.test(pkv));
      const nn=isPk||(v(r,'nn')&&mark(v(r,'nn')))||/^(N|NO|NOT\s*NULL|X|NN|FALSE|0)$/i.test(v(r,'nul'));
      t.columns.push({no:t.columns.length+1,name,comment:v(r,'ccmt'),type:base,len,scale:scale==='0'?'':scale,nullable:!nn,pk:isPk,pkSeq:isPk?(/^\d+$/.test(pkv)?+pkv:t.columns.filter(c=>c.pk).length+1):0,default:v(r,'def'),auto:!!v(r,'ai')&&mark(v(r,'ai'))});
    }
  }
  const tables=[...out.values()];
  const all=tables.flatMap(t=>t.columns);
  const hanC=all.filter(c=>HAN.test(c.name)).length,asciiCm=all.filter(c=>c.comment&&/^[A-Za-z_][\w$#]*$/.test(c.comment)).length;
  if(all.length&&hanC>all.length/2&&asciiCm>all.length/2)for(const c of all){const x=c.name;c.name=c.comment;c.comment=x;}
  return{tables};
}

return{convert,typeRows,genDDL,parseGrid,FIELDS,FLABEL,NAMES,convType,readDefinition};
})();
