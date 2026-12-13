package com.pange.dbtool;

import org.springframework.stereotype.Service;

import java.sql.*;
import java.util.*;

/**
 * 산출물 정의서에 들어갈 DB 정보를 한 번에 읽어요 (조회만 해요).
 * 테이블·컬럼 + 인덱스 · 제약조건 · 시퀀스 · 뷰 · 프로그램(프로시저/함수/트리거) 목록과 소스.
 * 화면(정의서 탭)이 이 JSON으로 양식에 맞춰 엑셀을 만들어요.
 * 권한이 없어 못 읽은 항목은 errors 에 이유를 담고 나머지는 계속 읽어요.
 */
@Service
public class ModelService {

    private final DriverLoader drivers;

    public ModelService(DriverLoader drivers) {
        this.drivers = drivers;
    }

    public record DbModel(Model.DbProduct db, String dbType, List<Model.TableDetail> tables,
                          List<Map<String, Object>> indexes, List<Map<String, Object>> constraints,
                          List<Map<String, Object>> sequences, List<Map<String, Object>> views,
                          List<Map<String, Object>> programs, List<Map<String, Object>> sources,
                          Map<String, String> errors) {}

    public DbModel read(ConnInfo c) throws SQLException {
        try (Connection conn = drivers.connect(c)) {
            DatabaseMetaData md = conn.getMetaData();
            String schema = c.type().normSchema(c.schemaOrDefault());
            Model.DbProduct db = new Model.DbProduct(md.getDatabaseProductName(), md.getDatabaseProductVersion(),
                    md.getDriverName() + " " + md.getDriverVersion(), c.url(), schema);
            List<Model.TableDetail> tables = SchemaReader.of(c.type()).details(conn, schema, List.of());
            Map<String, String> errors = new LinkedHashMap<>();
            Dialect d = switch (c.type()) {
                case ORACLE, TIBERO -> new Ora();
                case POSTGRES -> new Pg();
                case MSSQL -> new Ms();
                default -> new My();
            };
            List<Map<String, Object>> idx = safe(errors, "index", () -> d.indexes(conn, schema));
            List<Map<String, Object>> cons = safe(errors, "constraint", () -> d.constraints(conn, schema));
            List<Map<String, Object>> seq = safe(errors, "sequence", () -> d.sequences(conn, schema));
            List<Map<String, Object>> views = safe(errors, "view", () -> d.views(conn, schema));
            List<Map<String, Object>> progs = safe(errors, "program", () -> d.programs(conn, schema));
            List<Map<String, Object>> src = safe(errors, "source", () -> d.sources(conn, schema));
            // 소스 줄 수를 목록에 채워요
            Map<String, Integer> lines = new HashMap<>();
            for (Map<String, Object> s : src) lines.merge(s.get("name") + "\u0001" + s.get("type"), 1, Integer::sum);
            for (Map<String, Object> p : progs) {
                Integer n = lines.get(p.get("name") + "\u0001" + p.get("type"));
                if (n != null && isBlank(p.get("lines"))) p.put("lines", n);
            }
            return new DbModel(db, c.type().name(), tables, idx, cons, seq, views, progs, src, errors);
        }
    }

    /** 공통코드 테이블 읽기: 컬럼 이름은 실제 컬럼 목록에 있는 것만 받아요 (SQL에 이름을 그대로 넣으니까요) */
    public List<Map<String, Object>> codes(ConnInfo c, String table, Map<String, String> cols, int limit) throws SQLException {
        try (Connection conn = drivers.connect(c)) {
            String schema = c.type().normSchema(c.schemaOrDefault());
            List<Model.TableDetail> t = SchemaReader.of(c.type()).details(conn, schema, List.of(table));
            if (t.isEmpty()) throw new IllegalArgumentException("테이블을 찾을 수 없어요: " + table);
            Set<String> real = new HashSet<>();
            for (Model.ColumnInfo ci : t.get(0).columns()) real.add(ci.name());
            List<String> keys = new ArrayList<>(), sel = new ArrayList<>();
            for (Map.Entry<String, String> e : cols.entrySet()) {
                if (e.getValue() == null || e.getValue().isBlank()) continue;
                if (!real.contains(e.getValue())) throw new IllegalArgumentException("테이블에 없는 컬럼이에요: " + e.getValue());
                keys.add(e.getKey());
                sel.add(c.type().quote(e.getValue()));
            }
            if (sel.isEmpty()) throw new IllegalArgumentException("코드 컬럼을 하나 이상 골라주세요");
            String order = String.join(", ", sel.subList(0, Math.min(2, sel.size())));
            String sql = "SELECT " + String.join(", ", sel) + " FROM " + c.type().quote(schema) + "." + c.type().quote(table) + " ORDER BY " + order;
            List<Map<String, Object>> out = new ArrayList<>();
            try (Statement st = conn.createStatement()) {
                st.setMaxRows(limit > 0 ? limit : 20000);
                try (ResultSet rs = st.executeQuery(sql)) {
                    while (rs.next()) {
                        Map<String, Object> r = new LinkedHashMap<>();
                        for (int i = 0; i < keys.size(); i++) r.put(keys.get(i), rs.getString(i + 1));
                        out.add(r);
                    }
                }
            }
            return out;
        }
    }

    // ------------------------------------------------------------------ 공통 도우미

    interface Q { List<Map<String, Object>> get() throws SQLException; }

    private static List<Map<String, Object>> safe(Map<String, String> errors, String key, Q q) {
        try {
            return q.get();
        } catch (SQLException | RuntimeException e) {
            errors.put(key, e.getMessage());
            return List.of();
        }
    }

    /** 결과를 순서대로 읽어 별칭(소문자 카멜)으로 담아요. Oracle LONG 컬럼은 맨 뒤에 둬야 해요. */
    static List<Map<String, Object>> rows(Connection c, String sql, String... params) throws SQLException {
        List<Map<String, Object>> out = new ArrayList<>();
        try (PreparedStatement ps = c.prepareStatement(sql)) {
            for (int i = 0; i < params.length; i++) ps.setString(i + 1, params[i]);
            try (ResultSet rs = ps.executeQuery()) {
                ResultSetMetaData md = rs.getMetaData();
                while (rs.next()) {
                    Map<String, Object> r = new LinkedHashMap<>();
                    for (int i = 1; i <= md.getColumnCount(); i++) r.put(key(md.getColumnLabel(i)), rs.getString(i));
                    out.add(r);
                }
            }
        }
        return out;
    }

    private static final Map<String, String> KEYS = Map.ofEntries(
            Map.entry("TABLE_NAME", "table"), Map.entry("NAME", "name"), Map.entry("UNIQ", "unique"), Map.entry("PK", "pk"),
            Map.entry("COL", "col"), Map.entry("TYPE", "type"), Map.entry("R_TABLE", "rTable"), Map.entry("R_COL", "rCol"), Map.entry("R_COLUMNS", "rColumns"),
            Map.entry("DELETE_RULE", "deleteRule"), Map.entry("COND", "cond"), Map.entry("KIND", "kind"),
            Map.entry("START_V", "start"), Map.entry("INC", "inc"), Map.entry("MIN_V", "min"), Map.entry("MAX_V", "max"),
            Map.entry("CACHE_V", "cache"), Map.entry("CYCLE_V", "cycle"), Map.entry("LAST_V", "last"), Map.entry("OWNER_COL", "owner"),
            Map.entry("COMMENTS", "comment"), Map.entry("TEXT", "text"), Map.entry("TBL", "table"), Map.entry("EVENT", "event"),
            Map.entry("PARAMS", "params"), Map.entry("RETURNS", "returns"), Map.entry("STATUS", "status"), Map.entry("LINE_CNT", "lines"),
            Map.entry("CREATED", "created"), Map.entry("UPDATED", "updated"), Map.entry("LINE", "line"), Map.entry("POS", "pos"));

    private static String key(String label) {
        String u = label.toUpperCase(Locale.ROOT);
        return KEYS.getOrDefault(u, label.toLowerCase(Locale.ROOT));
    }

    /** (table, name, type) 이 같은 행을 하나로 묶고 col / rCol 을 ", " 로 이어요 */
    static List<Map<String, Object>> group(List<Map<String, Object>> in) {
        Map<String, Map<String, Object>> m = new LinkedHashMap<>();
        for (Map<String, Object> r : in) {
            String k = r.get("table") + "\u0001" + r.get("name") + "\u0001" + r.get("type");
            Map<String, Object> g = m.get(k);
            if (g == null) {
                g = new LinkedHashMap<>(r);
                g.put("columns", nz(r.remove("col")));
                g.put("rColumns", nz(r.remove("rCol")));
                g.remove("col");
                g.remove("rCol");
                g.remove("pos");
                m.put(k, g);
            } else {
                join(g, "columns", r.get("col"));
                join(g, "rColumns", r.get("rCol"));
            }
        }
        return new ArrayList<>(m.values());
    }

    private static void join(Map<String, Object> g, String k, Object v) {
        if (isBlank(v)) return;
        String cur = nz(g.get(k));
        g.put(k, cur.isEmpty() ? v.toString() : cur + ", " + v);
    }

    /** 한 덩어리 소스를 줄 단위 행으로 */
    static void addLines(List<Map<String, Object>> out, String name, String type, String body) {
        if (body == null) return;
        String[] ls = body.replace("\r\n", "\n").split("\n", -1);
        int n = ls.length;
        while (n > 0 && ls[n - 1].isBlank()) n--;
        for (int i = 0; i < n; i++) {
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("name", name);
            r.put("type", type);
            r.put("line", i + 1);
            r.put("text", ls[i]);
            out.add(r);
        }
    }

    static String nz(Object o) { return o == null ? "" : o.toString(); }

    static boolean isBlank(Object o) { return o == null || o.toString().isBlank(); }

    interface Dialect {
        List<Map<String, Object>> indexes(Connection c, String s) throws SQLException;
        List<Map<String, Object>> constraints(Connection c, String s) throws SQLException;
        List<Map<String, Object>> sequences(Connection c, String s) throws SQLException;
        List<Map<String, Object>> views(Connection c, String s) throws SQLException;
        List<Map<String, Object>> programs(Connection c, String s) throws SQLException;
        List<Map<String, Object>> sources(Connection c, String s) throws SQLException;
    }

    // ------------------------------------------------------------------ MariaDB / MySQL

    static final class My implements Dialect {
        public List<Map<String, Object>> indexes(Connection c, String s) throws SQLException {
            return group(rows(c, """
                    SELECT TABLE_NAME, INDEX_NAME AS NAME, CASE WHEN NON_UNIQUE = 0 THEN 'Y' ELSE '' END AS UNIQ,
                           CASE WHEN INDEX_NAME = 'PRIMARY' THEN 'Y' ELSE '' END AS PK,
                           CONCAT(COLUMN_NAME, CASE WHEN SUB_PART IS NOT NULL THEN CONCAT('(', SUB_PART, ')') ELSE '' END,
                                  CASE WHEN COLLATION = 'D' THEN ' DESC' ELSE '' END) AS COL, INDEX_TYPE AS TYPE
                      FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ?
                     ORDER BY TABLE_NAME, INDEX_NAME = 'PRIMARY' DESC, INDEX_NAME, SEQ_IN_INDEX""", s));
        }

        public List<Map<String, Object>> constraints(Connection c, String s) throws SQLException {
            List<Map<String, Object>> list = group(rows(c, """
                    SELECT tc.TABLE_NAME, tc.CONSTRAINT_NAME AS NAME,
                           CASE tc.CONSTRAINT_TYPE WHEN 'PRIMARY KEY' THEN 'PK' WHEN 'FOREIGN KEY' THEN 'FK' ELSE tc.CONSTRAINT_TYPE END AS TYPE,
                           k.COLUMN_NAME AS COL, k.REFERENCED_TABLE_NAME AS R_TABLE, k.REFERENCED_COLUMN_NAME AS R_COL, rc.DELETE_RULE
                      FROM information_schema.TABLE_CONSTRAINTS tc
                      LEFT JOIN information_schema.KEY_COLUMN_USAGE k
                             ON k.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA AND k.TABLE_NAME = tc.TABLE_NAME AND k.CONSTRAINT_NAME = tc.CONSTRAINT_NAME
                      LEFT JOIN information_schema.REFERENTIAL_CONSTRAINTS rc
                             ON rc.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA AND rc.CONSTRAINT_NAME = tc.CONSTRAINT_NAME AND rc.TABLE_NAME = tc.TABLE_NAME
                     WHERE tc.CONSTRAINT_SCHEMA = ?
                     ORDER BY tc.TABLE_NAME, FIELD(tc.CONSTRAINT_TYPE, 'PRIMARY KEY', 'UNIQUE', 'FOREIGN KEY', 'CHECK'), tc.CONSTRAINT_NAME, k.ORDINAL_POSITION""", s));
            try {
                Map<String, String> checks = new HashMap<>();
                for (Map<String, Object> r : rows(c, "SELECT CONSTRAINT_NAME AS NAME, CHECK_CLAUSE AS COND FROM information_schema.CHECK_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = ?", s))
                    checks.put(nz(r.get("name")), nz(r.get("cond")));
                for (Map<String, Object> r : list) if ("CHECK".equals(r.get("type"))) r.put("cond", checks.getOrDefault(nz(r.get("name")), ""));
            } catch (SQLException ignored) {
                // 오래된 버전엔 CHECK_CONSTRAINTS 가 없어요
            }
            return list;
        }

        public List<Map<String, Object>> sequences(Connection c, String s) throws SQLException {
            List<Map<String, Object>> out = new ArrayList<>();
            for (Map<String, Object> r : rows(c, "SELECT TABLE_NAME AS NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'SEQUENCE' ORDER BY TABLE_NAME", s)) {
                String n = nz(r.get("name"));
                Map<String, Object> x = new LinkedHashMap<>();
                x.put("name", n);
                x.put("kind", "SEQUENCE");
                try (Statement st = c.createStatement();
                     ResultSet rs = st.executeQuery("SELECT start_value, increment, minimum_value, maximum_value, cache_size, cycle_option FROM "
                             + DbType.MARIADB.quote(s) + "." + DbType.MARIADB.quote(n))) {
                    if (rs.next()) {
                        x.put("start", rs.getString(1)); x.put("inc", rs.getString(2)); x.put("min", rs.getString(3));
                        x.put("max", rs.getString(4)); x.put("cache", rs.getString(5)); x.put("cycle", rs.getInt(6) == 1 ? "Y" : "N");
                    }
                } catch (SQLException ignored) {
                    // 값은 못 읽어도 이름은 보여줘요
                }
                out.add(x);
            }
            // MariaDB는 시퀀스 대신 AUTO_INCREMENT를 많이 써요
            out.addAll(rows(c, """
                    SELECT CONCAT(t.TABLE_NAME, '.', c.COLUMN_NAME) AS NAME, 'AUTO_INCREMENT' AS KIND, '1' AS START_V, '1' AS INC,
                           t.AUTO_INCREMENT AS LAST_V, CONCAT(t.TABLE_NAME, '.', c.COLUMN_NAME) AS OWNER_COL
                      FROM information_schema.TABLES t
                      JOIN information_schema.COLUMNS c ON c.TABLE_SCHEMA = t.TABLE_SCHEMA AND c.TABLE_NAME = t.TABLE_NAME
                     WHERE t.TABLE_SCHEMA = ? AND c.EXTRA LIKE '%auto_increment%'
                     ORDER BY t.TABLE_NAME""", s));
            return out;
        }

        public List<Map<String, Object>> views(Connection c, String s) throws SQLException {
            List<Map<String, Object>> v = rows(c, """
                    SELECT v.TABLE_NAME AS NAME, t.TABLE_COMMENT AS COMMENTS, v.VIEW_DEFINITION AS TEXT
                      FROM information_schema.VIEWS v
                      LEFT JOIN information_schema.TABLES t ON t.TABLE_SCHEMA = v.TABLE_SCHEMA AND t.TABLE_NAME = v.TABLE_NAME
                     WHERE v.TABLE_SCHEMA = ? ORDER BY v.TABLE_NAME""", s);
            for (Map<String, Object> r : v) if ("VIEW".equalsIgnoreCase(nz(r.get("comment")))) r.put("comment", "");
            return v;
        }

        public List<Map<String, Object>> programs(Connection c, String s) throws SQLException {
            Map<String, String> params = new HashMap<>();
            try {
                for (Map<String, Object> r : rows(c, """
                        SELECT SPECIFIC_NAME AS NAME, CONCAT_WS(' ', PARAMETER_MODE, PARAMETER_NAME, DTD_IDENTIFIER) AS PARAMS
                          FROM information_schema.PARAMETERS WHERE SPECIFIC_SCHEMA = ? AND ORDINAL_POSITION > 0
                         ORDER BY SPECIFIC_NAME, ORDINAL_POSITION""", s))
                    params.merge(nz(r.get("name")), nz(r.get("params")), (a, b) -> a + ", " + b);
            } catch (SQLException ignored) {
                // 파라미터 권한이 없으면 비워요
            }
            List<Map<String, Object>> out = rows(c, """
                    SELECT ROUTINE_NAME AS NAME, ROUTINE_TYPE AS TYPE, '' AS TBL, '' AS EVENT, DTD_IDENTIFIER AS RETURNS,
                           DATE_FORMAT(CREATED, '%Y-%m-%d %H:%i') AS CREATED, DATE_FORMAT(LAST_ALTERED, '%Y-%m-%d %H:%i') AS UPDATED,
                           ROUTINE_COMMENT AS COMMENTS
                      FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = ? ORDER BY ROUTINE_TYPE, ROUTINE_NAME""", s);
            for (Map<String, Object> r : out) r.put("params", params.getOrDefault(nz(r.get("name")), ""));
            out.addAll(rows(c, """
                    SELECT TRIGGER_NAME AS NAME, 'TRIGGER' AS TYPE, EVENT_OBJECT_TABLE AS TBL,
                           CONCAT(ACTION_TIMING, ' ', EVENT_MANIPULATION) AS EVENT, DATE_FORMAT(CREATED, '%Y-%m-%d %H:%i') AS CREATED
                      FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ? ORDER BY TRIGGER_NAME""", s));
            return out;
        }

        public List<Map<String, Object>> sources(Connection c, String s) throws SQLException {
            List<Map<String, Object>> out = new ArrayList<>();
            for (Map<String, Object> r : rows(c, "SELECT ROUTINE_NAME AS NAME, ROUTINE_TYPE AS TYPE, ROUTINE_DEFINITION AS TEXT FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = ? ORDER BY ROUTINE_NAME", s))
                addLines(out, nz(r.get("name")), nz(r.get("type")), (String) r.get("text"));
            for (Map<String, Object> r : rows(c, "SELECT TRIGGER_NAME AS NAME, 'TRIGGER' AS TYPE, ACTION_STATEMENT AS TEXT FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ? ORDER BY TRIGGER_NAME", s))
                addLines(out, nz(r.get("name")), "TRIGGER", (String) r.get("text"));
            return out;
        }
    }

    // ------------------------------------------------------------------ Oracle / Tibero

    static final class Ora implements Dialect {
        public List<Map<String, Object>> indexes(Connection c, String s) throws SQLException {
            return group(rows(c, """
                    SELECT i.TABLE_NAME, i.INDEX_NAME AS NAME, CASE WHEN i.UNIQUENESS = 'UNIQUE' THEN 'Y' END AS UNIQ,
                           CASE WHEN EXISTS (SELECT 1 FROM ALL_CONSTRAINTS k WHERE k.OWNER = i.TABLE_OWNER
                                              AND k.INDEX_NAME = i.INDEX_NAME AND k.CONSTRAINT_TYPE = 'P') THEN 'Y' END AS PK,
                           ic.COLUMN_NAME || CASE WHEN ic.DESCEND = 'DESC' THEN ' DESC' END AS COL, i.INDEX_TYPE AS TYPE
                      FROM ALL_INDEXES i
                      JOIN ALL_IND_COLUMNS ic ON ic.INDEX_OWNER = i.OWNER AND ic.INDEX_NAME = i.INDEX_NAME
                     WHERE i.TABLE_OWNER = ? AND i.INDEX_TYPE <> 'LOB' AND i.TABLE_NAME NOT LIKE 'BIN$%'
                     ORDER BY i.TABLE_NAME, i.INDEX_NAME, ic.COLUMN_POSITION""", s));
        }

        public List<Map<String, Object>> constraints(Connection c, String s) throws SQLException {
            // SEARCH_CONDITION 은 LONG 이라 맨 뒤
            List<Map<String, Object>> raw = rows(c, """
                    SELECT con.TABLE_NAME, con.CONSTRAINT_NAME AS NAME,
                           DECODE(con.CONSTRAINT_TYPE, 'P', 'PK', 'U', 'UNIQUE', 'R', 'FK', 'CHECK') AS TYPE,
                           cc.COLUMN_NAME AS COL, rcon.TABLE_NAME AS R_TABLE, rcc.COLUMN_NAME AS R_COL,
                           CASE WHEN con.CONSTRAINT_TYPE = 'R' THEN con.DELETE_RULE END AS DELETE_RULE,
                           con.GENERATED AS GEN, con.SEARCH_CONDITION AS COND
                      FROM ALL_CONSTRAINTS con
                      LEFT JOIN ALL_CONS_COLUMNS cc ON cc.OWNER = con.OWNER AND cc.CONSTRAINT_NAME = con.CONSTRAINT_NAME
                      LEFT JOIN ALL_CONSTRAINTS rcon ON rcon.OWNER = con.R_OWNER AND rcon.CONSTRAINT_NAME = con.R_CONSTRAINT_NAME
                      LEFT JOIN ALL_CONS_COLUMNS rcc ON rcc.OWNER = rcon.OWNER AND rcc.CONSTRAINT_NAME = rcon.CONSTRAINT_NAME
                                                    AND rcc.POSITION = cc.POSITION
                     WHERE con.OWNER = ? AND con.CONSTRAINT_TYPE IN ('P','U','R','C') AND con.TABLE_NAME NOT LIKE 'BIN$%'
                     ORDER BY con.TABLE_NAME, DECODE(con.CONSTRAINT_TYPE,'P',1,'U',2,'R',3,4), con.CONSTRAINT_NAME, cc.POSITION""", s);
            // 이름 없이 생긴 NOT NULL 체크는 테이블 정의서에 이미 있어서 빼요
            raw.removeIf(r -> "CHECK".equals(r.get("type")) && "GENERATED NAME".equals(r.get("gen"))
                    && nz(r.get("cond")).trim().toUpperCase(Locale.ROOT).endsWith("IS NOT NULL"));
            for (Map<String, Object> r : raw) r.remove("gen");
            return group(raw);
        }

        public List<Map<String, Object>> sequences(Connection c, String s) throws SQLException {
            List<Map<String, Object>> out = rows(c, """
                    SELECT SEQUENCE_NAME AS NAME, CASE WHEN SEQUENCE_NAME LIKE 'ISEQ$$%' THEN 'IDENTITY' ELSE 'SEQUENCE' END AS KIND,
                           INCREMENT_BY AS INC, MIN_VALUE AS MIN_V, MAX_VALUE AS MAX_V, CACHE_SIZE AS CACHE_V,
                           CYCLE_FLAG AS CYCLE_V, LAST_NUMBER AS LAST_V
                      FROM ALL_SEQUENCES WHERE SEQUENCE_OWNER = ? ORDER BY SEQUENCE_NAME""", s);
            try {
                Map<String, String> owner = new HashMap<>();
                for (Map<String, Object> r : rows(c, "SELECT SEQUENCE_NAME AS NAME, TABLE_NAME || '.' || COLUMN_NAME AS OWNER_COL FROM ALL_TAB_IDENTITY_COLS WHERE OWNER = ?", s))
                    owner.put(nz(r.get("name")), nz(r.get("owner")));
                for (Map<String, Object> r : out) r.put("owner", owner.getOrDefault(nz(r.get("name")), ""));
            } catch (SQLException ignored) {
                // 11g·Tibero 에는 IDENTITY 뷰가 없어요
            }
            return out;
        }

        public List<Map<String, Object>> views(Connection c, String s) throws SQLException {
            return rows(c, """
                    SELECT v.VIEW_NAME AS NAME, tc.COMMENTS, v.TEXT
                      FROM ALL_VIEWS v LEFT JOIN ALL_TAB_COMMENTS tc ON tc.OWNER = v.OWNER AND tc.TABLE_NAME = v.VIEW_NAME
                     WHERE v.OWNER = ? ORDER BY v.VIEW_NAME""", s);
        }

        public List<Map<String, Object>> programs(Connection c, String s) throws SQLException {
            Map<String, String> params = new HashMap<>(), returns = new HashMap<>();
            try {
                for (Map<String, Object> r : rows(c, """
                        SELECT NVL2(PACKAGE_NAME, PACKAGE_NAME || '.', '') || OBJECT_NAME AS NAME, ARGUMENT_NAME AS ARG,
                               IN_OUT AS MODE_, DATA_TYPE AS DT, POSITION AS POS
                          FROM ALL_ARGUMENTS WHERE OWNER = ? AND DATA_LEVEL = 0
                         ORDER BY PACKAGE_NAME, OBJECT_NAME, OVERLOAD, POSITION""", s)) {
                    String n = nz(r.get("name"));
                    if ("0".equals(nz(r.get("pos"))) && isBlank(r.get("arg"))) returns.put(n, nz(r.get("dt")));
                    else params.merge(n, (nz(r.get("mode_")) + " " + nz(r.get("arg")) + " " + nz(r.get("dt"))).trim(), (a, b) -> a + ", " + b);
                }
            } catch (SQLException ignored) {
                // 파라미터 권한이 없으면 비워요
            }
            List<Map<String, Object>> out = rows(c, """
                    SELECT o.OBJECT_NAME AS NAME, o.OBJECT_TYPE AS TYPE, t.TABLE_NAME AS TBL,
                           t.TRIGGER_TYPE || ' ' || t.TRIGGERING_EVENT AS EVENT, o.STATUS,
                           TO_CHAR(o.CREATED, 'YYYY-MM-DD HH24:MI') AS CREATED, TO_CHAR(o.LAST_DDL_TIME, 'YYYY-MM-DD HH24:MI') AS UPDATED
                      FROM ALL_OBJECTS o
                      LEFT JOIN ALL_TRIGGERS t ON t.OWNER = o.OWNER AND t.TRIGGER_NAME = o.OBJECT_NAME AND o.OBJECT_TYPE = 'TRIGGER'
                     WHERE o.OWNER = ? AND o.OBJECT_TYPE IN ('PROCEDURE','FUNCTION','PACKAGE','PACKAGE BODY','TRIGGER','TYPE','TYPE BODY')
                     ORDER BY DECODE(o.OBJECT_TYPE,'PACKAGE',1,'PACKAGE BODY',2,'PROCEDURE',3,'FUNCTION',4,'TRIGGER',5,6), o.OBJECT_NAME""", s);
            for (Map<String, Object> r : out) {
                String n = nz(r.get("name"));
                r.put("params", params.getOrDefault(n, ""));
                r.put("returns", returns.getOrDefault(n, ""));
                if (nz(r.get("event")).isBlank()) r.put("event", "");
            }
            return out;
        }

        public List<Map<String, Object>> sources(Connection c, String s) throws SQLException {
            List<Map<String, Object>> out = rows(c, "SELECT NAME, TYPE, LINE, TEXT FROM ALL_SOURCE WHERE OWNER = ? ORDER BY NAME, TYPE, LINE", s);
            for (Map<String, Object> r : out) r.put("text", nz(r.get("text")).replaceAll("[\\r\\n]+$", ""));
            return out;
        }
    }

    // ------------------------------------------------------------------ PostgreSQL

    static final class Pg implements Dialect {
        public List<Map<String, Object>> indexes(Connection c, String s) throws SQLException {
            return rows(c, """
                    SELECT t.relname AS TABLE_NAME, i.relname AS NAME, CASE WHEN ix.indisunique THEN 'Y' ELSE '' END AS UNIQ,
                           CASE WHEN ix.indisprimary THEN 'Y' ELSE '' END AS PK,
                           (SELECT string_agg(pg_get_indexdef(ix.indexrelid, k, true)
                                              || CASE WHEN ix.indoption[k - 1] & 1 = 1 THEN ' DESC' ELSE '' END, ', ' ORDER BY k)
                              FROM generate_series(1, ix.indnkeyatts) k) AS COLUMNS,
                           upper(am.amname) AS TYPE
                      FROM pg_index ix
                      JOIN pg_class i ON i.oid = ix.indexrelid
                      JOIN pg_class t ON t.oid = ix.indrelid
                      JOIN pg_namespace n ON n.oid = t.relnamespace
                      JOIN pg_am am ON am.oid = i.relam
                     WHERE n.nspname = ? AND t.relkind IN ('r', 'p', 'm')
                     ORDER BY t.relname, ix.indisprimary DESC, i.relname""", s);
        }

        public List<Map<String, Object>> constraints(Connection c, String s) throws SQLException {
            return rows(c, """
                    SELECT t.relname AS TABLE_NAME, con.conname AS NAME,
                           CASE con.contype WHEN 'p' THEN 'PK' WHEN 'u' THEN 'UNIQUE' WHEN 'f' THEN 'FK' ELSE 'CHECK' END AS TYPE,
                           (SELECT string_agg(a.attname, ', ' ORDER BY k.ord) FROM unnest(con.conkey) WITH ORDINALITY k(n, ord)
                              JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.n) AS COLUMNS,
                           rt.relname AS R_TABLE,
                           (SELECT string_agg(a.attname, ', ' ORDER BY k.ord) FROM unnest(con.confkey) WITH ORDINALITY k(n, ord)
                              JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.n) AS R_COLUMNS,
                           CASE WHEN con.contype = 'f' THEN CASE con.confdeltype WHEN 'c' THEN 'CASCADE' WHEN 'n' THEN 'SET NULL'
                                WHEN 'r' THEN 'RESTRICT' WHEN 'd' THEN 'SET DEFAULT' ELSE 'NO ACTION' END END AS DELETE_RULE,
                           CASE WHEN con.contype = 'c' THEN pg_get_constraintdef(con.oid, true) END AS COND
                      FROM pg_constraint con
                      JOIN pg_class t ON t.oid = con.conrelid
                      JOIN pg_namespace n ON n.oid = t.relnamespace
                      LEFT JOIN pg_class rt ON rt.oid = con.confrelid
                     WHERE n.nspname = ? AND con.contype IN ('p', 'u', 'f', 'c')
                     ORDER BY t.relname, position(con.contype IN 'pufc'), con.conname""", s);
        }

        public List<Map<String, Object>> sequences(Connection c, String s) throws SQLException {
            return rows(c, """
                    SELECT sq.sequencename AS NAME,
                           CASE WHEN EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = sc.oid AND d.deptype = 'i') THEN 'IDENTITY'
                                WHEN EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = sc.oid AND d.deptype = 'a') THEN 'SERIAL'
                                ELSE 'SEQUENCE' END AS KIND,
                           sq.start_value AS START_V, sq.increment_by AS INC, sq.min_value AS MIN_V, sq.max_value AS MAX_V,
                           sq.cache_size AS CACHE_V, CASE WHEN sq.cycle THEN 'Y' ELSE 'N' END AS CYCLE_V, sq.last_value AS LAST_V,
                           (SELECT tc.relname || '.' || a.attname FROM pg_depend d
                              JOIN pg_class tc ON tc.oid = d.refobjid
                              JOIN pg_attribute a ON a.attrelid = tc.oid AND a.attnum = d.refobjsubid
                             WHERE d.objid = sc.oid AND d.deptype IN ('a', 'i') LIMIT 1) AS OWNER_COL
                      FROM pg_sequences sq
                      JOIN pg_namespace n ON n.nspname = sq.schemaname
                      JOIN pg_class sc ON sc.relname = sq.sequencename AND sc.relnamespace = n.oid
                     WHERE sq.schemaname = ? ORDER BY sq.sequencename""", s);
        }

        public List<Map<String, Object>> views(Connection c, String s) throws SQLException {
            return rows(c, """
                    SELECT v.relname AS NAME, obj_description(v.oid, 'pg_class') AS COMMENTS, pg_get_viewdef(v.oid, true) AS TEXT
                      FROM pg_class v JOIN pg_namespace n ON n.oid = v.relnamespace
                     WHERE n.nspname = ? AND v.relkind IN ('v', 'm') ORDER BY v.relname""", s);
        }

        public List<Map<String, Object>> programs(Connection c, String s) throws SQLException {
            List<Map<String, Object>> out = rows(c, """
                    SELECT p.proname AS NAME,
                           CASE p.prokind WHEN 'p' THEN 'PROCEDURE' WHEN 'a' THEN 'AGGREGATE' WHEN 'w' THEN 'WINDOW' ELSE 'FUNCTION' END AS TYPE,
                           '' AS TBL, '' AS EVENT, pg_get_function_arguments(p.oid) AS PARAMS, pg_get_function_result(p.oid) AS RETURNS,
                           obj_description(p.oid, 'pg_proc') AS COMMENTS
                      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                     WHERE n.nspname = ? AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
                     ORDER BY 2, 1""", s);
            out.addAll(rows(c, """
                    SELECT tg.tgname AS NAME, 'TRIGGER' AS TYPE, t.relname AS TBL,
                           regexp_replace(pg_get_triggerdef(tg.oid), '^CREATE (CONSTRAINT )?TRIGGER \\S+ (\\w+ [\\w ]+?) ON .*$', '\\2') AS EVENT,
                           CASE tg.tgenabled WHEN 'D' THEN 'DISABLED' ELSE 'ENABLED' END AS STATUS
                      FROM pg_trigger tg JOIN pg_class t ON t.oid = tg.tgrelid JOIN pg_namespace n ON n.oid = t.relnamespace
                     WHERE n.nspname = ? AND NOT tg.tgisinternal ORDER BY tg.tgname""", s));
            return out;
        }

        public List<Map<String, Object>> sources(Connection c, String s) throws SQLException {
            List<Map<String, Object>> out = new ArrayList<>();
            for (Map<String, Object> r : rows(c, """
                    SELECT p.proname AS NAME, CASE p.prokind WHEN 'p' THEN 'PROCEDURE' WHEN 'a' THEN 'AGGREGATE' WHEN 'w' THEN 'WINDOW' ELSE 'FUNCTION' END AS TYPE,
                           CASE WHEN p.prokind IN ('f', 'p') THEN pg_get_functiondef(p.oid) ELSE p.prosrc END AS TEXT
                      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                     WHERE n.nspname = ? AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
                     ORDER BY 1""", s))
                addLines(out, nz(r.get("name")), nz(r.get("type")), (String) r.get("text"));
            for (Map<String, Object> r : rows(c, """
                    SELECT tg.tgname AS NAME, pg_get_triggerdef(tg.oid, true) AS TEXT
                      FROM pg_trigger tg JOIN pg_class t ON t.oid = tg.tgrelid JOIN pg_namespace n ON n.oid = t.relnamespace
                     WHERE n.nspname = ? AND NOT tg.tgisinternal ORDER BY 1""", s))
                addLines(out, nz(r.get("name")), "TRIGGER", (String) r.get("text"));
            return out;
        }
    }

    // ------------------------------------------------------------------ SQL Server

    static final class Ms implements Dialect {
        public List<Map<String, Object>> indexes(Connection c, String s) throws SQLException {
            return group(rows(c, """
                    SELECT t.name AS TABLE_NAME, i.name AS NAME, CASE WHEN i.is_unique = 1 THEN 'Y' ELSE '' END AS UNIQ,
                           CASE WHEN i.is_primary_key = 1 THEN 'Y' ELSE '' END AS PK,
                           col.name + CASE WHEN ic.is_descending_key = 1 THEN ' DESC' ELSE '' END AS COL, i.type_desc AS TYPE
                      FROM sys.indexes i
                      JOIN sys.tables t ON t.object_id = i.object_id
                      JOIN sys.schemas sc ON sc.schema_id = t.schema_id
                      JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id AND ic.is_included_column = 0
                      JOIN sys.columns col ON col.object_id = ic.object_id AND col.column_id = ic.column_id
                     WHERE sc.name = ? AND i.type > 0
                     ORDER BY t.name, i.is_primary_key DESC, i.name, ic.key_ordinal""", s));
        }

        public List<Map<String, Object>> constraints(Connection c, String s) throws SQLException {
            List<Map<String, Object>> out = new ArrayList<>(group(rows(c, """
                    SELECT t.name AS TABLE_NAME, kc.name AS NAME, CASE kc.type WHEN 'PK' THEN 'PK' ELSE 'UNIQUE' END AS TYPE, col.name AS COL
                      FROM sys.key_constraints kc
                      JOIN sys.tables t ON t.object_id = kc.parent_object_id
                      JOIN sys.schemas sc ON sc.schema_id = t.schema_id
                      JOIN sys.index_columns ic ON ic.object_id = kc.parent_object_id AND ic.index_id = kc.unique_index_id
                      JOIN sys.columns col ON col.object_id = ic.object_id AND col.column_id = ic.column_id
                     WHERE sc.name = ?
                     ORDER BY t.name, kc.type, kc.name, ic.key_ordinal""", s)));
            out.addAll(group(rows(c, """
                    SELECT t.name AS TABLE_NAME, fk.name AS NAME, 'FK' AS TYPE, pc.name AS COL, rt.name AS R_TABLE, rc.name AS R_COL,
                           REPLACE(fk.delete_referential_action_desc, '_', ' ') AS DELETE_RULE
                      FROM sys.foreign_keys fk
                      JOIN sys.tables t ON t.object_id = fk.parent_object_id
                      JOIN sys.schemas sc ON sc.schema_id = t.schema_id
                      JOIN sys.tables rt ON rt.object_id = fk.referenced_object_id
                      JOIN sys.foreign_key_columns fkc ON fkc.constraint_object_id = fk.object_id
                      JOIN sys.columns pc ON pc.object_id = fkc.parent_object_id AND pc.column_id = fkc.parent_column_id
                      JOIN sys.columns rc ON rc.object_id = fkc.referenced_object_id AND rc.column_id = fkc.referenced_column_id
                     WHERE sc.name = ?
                     ORDER BY t.name, fk.name, fkc.constraint_column_id""", s)));
            out.addAll(rows(c, """
                    SELECT t.name AS TABLE_NAME, ck.name AS NAME, 'CHECK' AS TYPE, ISNULL(col.name, '') AS COLUMNS, ck.definition AS COND
                      FROM sys.check_constraints ck
                      JOIN sys.tables t ON t.object_id = ck.parent_object_id
                      JOIN sys.schemas sc ON sc.schema_id = t.schema_id
                      LEFT JOIN sys.columns col ON col.object_id = ck.parent_object_id AND col.column_id = ck.parent_column_id
                     WHERE sc.name = ?
                     ORDER BY t.name, ck.name""", s));
            out.sort(Comparator.comparing((Map<String, Object> r) -> nz(r.get("table")))
                    .thenComparing(r -> List.of("PK", "UNIQUE", "FK", "CHECK").indexOf(nz(r.get("type")))));
            return out;
        }

        public List<Map<String, Object>> sequences(Connection c, String s) throws SQLException {
            List<Map<String, Object>> out = rows(c, """
                    SELECT sq.name AS NAME, 'SEQUENCE' AS KIND, CAST(sq.start_value AS NVARCHAR(40)) AS START_V,
                           CAST(sq.increment AS NVARCHAR(40)) AS INC, CAST(sq.minimum_value AS NVARCHAR(40)) AS MIN_V,
                           CAST(sq.maximum_value AS NVARCHAR(40)) AS MAX_V, CAST(sq.cache_size AS NVARCHAR(40)) AS CACHE_V,
                           CASE WHEN sq.is_cycling = 1 THEN 'Y' ELSE 'N' END AS CYCLE_V, CAST(sq.current_value AS NVARCHAR(40)) AS LAST_V
                      FROM sys.sequences sq JOIN sys.schemas sc ON sc.schema_id = sq.schema_id
                     WHERE sc.name = ? ORDER BY sq.name""", s);
            out.addAll(rows(c, """
                    SELECT t.name + '.' + ic.name AS NAME, 'IDENTITY' AS KIND, CAST(ic.seed_value AS NVARCHAR(40)) AS START_V,
                           CAST(ic.increment_value AS NVARCHAR(40)) AS INC, CAST(ic.last_value AS NVARCHAR(40)) AS LAST_V,
                           t.name + '.' + ic.name AS OWNER_COL
                      FROM sys.identity_columns ic
                      JOIN sys.tables t ON t.object_id = ic.object_id
                      JOIN sys.schemas sc ON sc.schema_id = t.schema_id
                     WHERE sc.name = ? ORDER BY t.name""", s));
            return out;
        }

        public List<Map<String, Object>> views(Connection c, String s) throws SQLException {
            return rows(c, """
                    SELECT v.name AS NAME, CAST(ep.value AS NVARCHAR(4000)) AS COMMENTS, m.definition AS TEXT
                      FROM sys.views v
                      JOIN sys.schemas sc ON sc.schema_id = v.schema_id
                      LEFT JOIN sys.sql_modules m ON m.object_id = v.object_id
                      LEFT JOIN sys.extended_properties ep ON ep.major_id = v.object_id AND ep.minor_id = 0 AND ep.class = 1 AND ep.name = 'MS_Description'
                     WHERE sc.name = ? ORDER BY v.name""", s);
        }

        public List<Map<String, Object>> programs(Connection c, String s) throws SQLException {
            Map<String, String> params = new HashMap<>();
            try {
                for (Map<String, Object> r : rows(c, """
                        SELECT o.name AS NAME, p.name + ' ' + ty.name + CASE WHEN p.is_output = 1 THEN ' OUTPUT' ELSE '' END AS PARAMS
                          FROM sys.parameters p
                          JOIN sys.objects o ON o.object_id = p.object_id
                          JOIN sys.schemas sc ON sc.schema_id = o.schema_id
                          JOIN sys.types ty ON ty.user_type_id = p.user_type_id
                         WHERE sc.name = ? AND p.parameter_id > 0
                         ORDER BY o.name, p.parameter_id""", s))
                    params.merge(nz(r.get("name")), nz(r.get("params")), (a, b) -> a + ", " + b);
            } catch (SQLException ignored) {
                // 파라미터 권한이 없으면 비워요
            }
            List<Map<String, Object>> out = rows(c, """
                    SELECT o.name AS NAME,
                           CASE o.type WHEN 'P' THEN 'PROCEDURE' WHEN 'TR' THEN 'TRIGGER' ELSE 'FUNCTION' END AS TYPE,
                           ISNULL(pt.name, '') AS TBL,
                           CASE WHEN o.type = 'TR' THEN (CASE WHEN tr.is_instead_of_trigger = 1 THEN 'INSTEAD OF' ELSE 'AFTER' END) ELSE '' END AS EVENT,
                           CASE WHEN tr.is_disabled = 1 THEN 'DISABLED' ELSE '' END AS STATUS,
                           CONVERT(NVARCHAR(16), o.create_date, 120) AS CREATED, CONVERT(NVARCHAR(16), o.modify_date, 120) AS UPDATED,
                           CAST(ep.value AS NVARCHAR(4000)) AS COMMENTS
                      FROM sys.objects o
                      JOIN sys.schemas sc ON sc.schema_id = o.schema_id
                      LEFT JOIN sys.triggers tr ON tr.object_id = o.object_id
                      LEFT JOIN sys.objects pt ON pt.object_id = o.parent_object_id AND o.type = 'TR'
                      LEFT JOIN sys.extended_properties ep ON ep.major_id = o.object_id AND ep.minor_id = 0 AND ep.class = 1 AND ep.name = 'MS_Description'
                     WHERE sc.name = ? AND o.type IN ('P', 'FN', 'IF', 'TF', 'TR') AND o.is_ms_shipped = 0
                     ORDER BY 2, 1""", s);
            for (Map<String, Object> r : out) r.put("params", params.getOrDefault(nz(r.get("name")), ""));
            return out;
        }

        public List<Map<String, Object>> sources(Connection c, String s) throws SQLException {
            List<Map<String, Object>> out = new ArrayList<>();
            for (Map<String, Object> r : rows(c, """
                    SELECT o.name AS NAME, CASE o.type WHEN 'P' THEN 'PROCEDURE' WHEN 'TR' THEN 'TRIGGER' ELSE 'FUNCTION' END AS TYPE,
                           m.definition AS TEXT
                      FROM sys.objects o JOIN sys.schemas sc ON sc.schema_id = o.schema_id
                      JOIN sys.sql_modules m ON m.object_id = o.object_id
                     WHERE sc.name = ? AND o.type IN ('P', 'FN', 'IF', 'TF', 'TR') ORDER BY o.name""", s))
                addLines(out, nz(r.get("name")), nz(r.get("type")), (String) r.get("text"));
            return out;
        }
    }
}
