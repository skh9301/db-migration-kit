package com.pange.dbtool;

import org.apache.poi.ss.usermodel.*;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.springframework.stereotype.Service;

import java.io.ByteArrayOutputStream;
import java.sql.*;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

/**
 * DB 메타데이터로 SI 산출물(정의서)을 만들어요.
 * 테이블 목록·테이블 정의서 · 인덱스 · 제약조건 · 시퀀스 · 뷰 · 프로그램(프로시저/함수/트리거) 목록과 소스
 * 모두 조회만 해요.
 */
@Service
public class DocService {

    /** 화면에 보여줄 순서 */
    public static final List<String> TYPES = List.of("table", "index", "constraint", "sequence", "view", "program");
    private static final Map<String, String> TITLE = Map.of(
            "table", "테이블 정의서", "index", "인덱스 정의서", "constraint", "제약조건 정의서",
            "sequence", "시퀀스 정의서", "view", "뷰 정의서", "program", "프로그램 정의서");

    private final DriverLoader drivers;

    public DocService(DriverLoader drivers) {
        this.drivers = drivers;
    }

    /** 한 시트에 들어갈 표 */
    record Table(String sheet, String title, String[] head, int[] width, List<String[]> rows, int wrapCol) {}

    public record Summary(Model.DbProduct db, Map<String, Integer> counts, Map<String, String> notes) {}

    public Summary summary(ConnInfo c) throws SQLException {
        try (Connection conn = drivers.connect(c)) {
            Map<String, Integer> counts = new LinkedHashMap<>();
            Map<String, String> notes = new LinkedHashMap<>();
            String schema = c.schemaOrDefault();
            counts.put("table", SchemaReader.of(c.type()).tables(conn, schema).size());
            for (String t : TYPES) {
                if (t.equals("table")) continue;
                try {
                    counts.put(t, collect(conn, c.type(), schema, t).get(0).rows().size());
                } catch (SQLException e) {
                    counts.put(t, -1);
                    notes.put(t, e.getMessage());
                }
            }
            return new Summary(product(conn, c), counts, notes);
        }
    }

    /** type 하나 또는 "all" (전부 한 파일) */
    public byte[] build(ConnInfo c, String type) throws Exception {
        try (Connection conn = drivers.connect(c);
             XSSFWorkbook wb = new XSSFWorkbook();
             ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            String schema = c.schemaOrDefault();
            Model.DbProduct db = product(conn, c);
            DefinitionExcelWriter.Styles st = new DefinitionExcelWriter.Styles(wb);
            DefinitionExcelWriter defs = new DefinitionExcelWriter();
            List<String> types = "all".equals(type) ? TYPES : List.of(type);
            List<Model.TableDetail> tableDetails = null;
            Set<String> used = new HashSet<>();
            List<String> errors = new ArrayList<>();
            for (String t : types) {
                if (t.equals("table")) {
                    tableDetails = SchemaReader.of(c.type()).details(conn, schema, List.of());
                    defs.writeIndexInto(wb, st, db, tableDetails);
                    used.add("테이블목록");
                    continue;
                }
                try {
                    for (Table tb : collect(conn, c.type(), schema, t)) {
                        writeSheet(wb, st, db, tb);
                        used.add(tb.sheet());
                    }
                } catch (SQLException e) {
                    errors.add(TITLE.get(t) + ": " + e.getMessage());
                }
            }
            if (!errors.isEmpty()) {
                writeSheet(wb, st, db, new Table("조회 실패", "권한 등으로 못 읽은 정의서",
                        new String[]{"No", "내용"}, new int[]{6, 120},
                        numbered(errors.stream().map(e -> new String[]{e}).toList()), 1));
            }
            // 테이블별 시트는 맨 뒤에 (시트가 많아서)
            if (tableDetails != null) defs.writeTables(wb, st, tableDetails, used);
            wb.write(bos);
            return bos.toByteArray();
        }
    }

    public static String fileTitle(String type) {
        return "all".equals(type) ? "DB 정의서 모음" : TITLE.getOrDefault(type, type);
    }

    // ------------------------------------------------------------------ 조회

    private List<Table> collect(Connection conn, DbType type, String schema, String t) throws SQLException {
        boolean ora = type.oracleFamily();
        String owner = ora ? schema.toUpperCase(Locale.ROOT) : schema;
        return switch (t) {
            case "index" -> List.of(ora ? oraIndexes(conn, owner) : myIndexes(conn, owner));
            case "constraint" -> List.of(ora ? oraConstraints(conn, owner) : myConstraints(conn, owner));
            case "sequence" -> List.of(ora ? oraSequences(conn, owner) : mySequences(conn, owner));
            case "view" -> List.of(ora ? oraViews(conn, owner) : myViews(conn, owner));
            case "program" -> ora ? oraPrograms(conn, owner) : myPrograms(conn, owner);
            default -> throw new SQLException("알 수 없는 정의서: " + t);
        };
    }

    private static final String[] IDX_HEAD = {"No", "테이블", "인덱스명", "유일", "컬럼 (순서)", "종류", "비고"};
    private static final int[] IDX_W = {6, 28, 32, 7, 44, 12, 24};

    private Table myIndexes(Connection c, String schema) throws SQLException {
        Map<String, String[]> m = new LinkedHashMap<>();
        try (PreparedStatement ps = c.prepareStatement("""
                SELECT TABLE_NAME, INDEX_NAME, NON_UNIQUE, SEQ_IN_INDEX, COLUMN_NAME, SUB_PART, INDEX_TYPE, INDEX_COMMENT
                  FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ?
                 ORDER BY TABLE_NAME, INDEX_NAME = 'PRIMARY' DESC, INDEX_NAME, SEQ_IN_INDEX""")) {
            ps.setString(1, schema);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    String key = rs.getString(1) + "\u0001" + rs.getString(2);
                    String col = rs.getString(5) + (rs.getString(6) != null ? "(" + rs.getString(6) + ")" : "");
                    String[] r = m.get(key);
                    if (r == null) {
                        String idx = rs.getString(2);
                        m.put(key, new String[]{rs.getString(1), idx, rs.getInt(3) == 0 ? "Y" : "",
                                col, rs.getString(7), ("PRIMARY".equals(idx) ? "PK " : "") + nz(rs.getString(8))});
                    } else r[3] += ", " + col;
                }
            }
        }
        return new Table("인덱스", "인덱스 정의서", IDX_HEAD, IDX_W, numbered(new ArrayList<>(m.values())), -1);
    }

    private Table oraIndexes(Connection c, String owner) throws SQLException {
        Map<String, String[]> m = new LinkedHashMap<>();
        try (PreparedStatement ps = c.prepareStatement("""
                SELECT i.TABLE_NAME, i.INDEX_NAME, i.UNIQUENESS, ic.COLUMN_NAME, ic.DESCEND, i.INDEX_TYPE,
                       CASE WHEN EXISTS (SELECT 1 FROM ALL_CONSTRAINTS k
                                          WHERE k.OWNER = i.TABLE_OWNER AND k.INDEX_NAME = i.INDEX_NAME
                                            AND k.CONSTRAINT_TYPE = 'P') THEN 'PK' END
                  FROM ALL_INDEXES i
                  JOIN ALL_IND_COLUMNS ic ON ic.INDEX_OWNER = i.OWNER AND ic.INDEX_NAME = i.INDEX_NAME
                 WHERE i.TABLE_OWNER = ? AND i.INDEX_TYPE <> 'LOB'
                 ORDER BY i.TABLE_NAME, i.INDEX_NAME, ic.COLUMN_POSITION""")) {
            ps.setString(1, owner);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    String key = rs.getString(1) + "\u0001" + rs.getString(2);
                    String col = rs.getString(4) + ("DESC".equals(rs.getString(5)) ? " DESC" : "");
                    if (col.startsWith("SYS_NC")) col += " (함수 기반)";
                    String[] r = m.get(key);
                    if (r == null) m.put(key, new String[]{rs.getString(1), rs.getString(2),
                            "UNIQUE".equals(rs.getString(3)) ? "Y" : "", col, rs.getString(6), nz(rs.getString(7))});
                    else r[3] += ", " + col;
                }
            }
        }
        return new Table("인덱스", "인덱스 정의서", IDX_HEAD, IDX_W, numbered(new ArrayList<>(m.values())), -1);
    }

    private static final String[] CON_HEAD = {"No", "테이블", "제약조건명", "종류", "컬럼", "참조 테이블", "참조 컬럼", "삭제 규칙", "조건"};
    private static final int[] CON_W = {6, 26, 32, 8, 32, 26, 26, 12, 40};

    private Table myConstraints(Connection c, String schema) throws SQLException {
        Map<String, String[]> m = new LinkedHashMap<>();
        try (PreparedStatement ps = c.prepareStatement("""
                SELECT tc.TABLE_NAME, tc.CONSTRAINT_NAME, tc.CONSTRAINT_TYPE, k.COLUMN_NAME,
                       k.REFERENCED_TABLE_NAME, k.REFERENCED_COLUMN_NAME, rc.DELETE_RULE
                  FROM information_schema.TABLE_CONSTRAINTS tc
                  LEFT JOIN information_schema.KEY_COLUMN_USAGE k
                         ON k.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA AND k.TABLE_NAME = tc.TABLE_NAME
                        AND k.CONSTRAINT_NAME = tc.CONSTRAINT_NAME
                  LEFT JOIN information_schema.REFERENTIAL_CONSTRAINTS rc
                         ON rc.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA AND rc.CONSTRAINT_NAME = tc.CONSTRAINT_NAME
                        AND rc.TABLE_NAME = tc.TABLE_NAME
                 WHERE tc.CONSTRAINT_SCHEMA = ?
                 ORDER BY tc.TABLE_NAME, FIELD(tc.CONSTRAINT_TYPE,'PRIMARY KEY','UNIQUE','FOREIGN KEY','CHECK'),
                          tc.CONSTRAINT_NAME, k.ORDINAL_POSITION""")) {
            ps.setString(1, schema);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    String key = rs.getString(1) + "\u0001" + rs.getString(2) + "\u0001" + rs.getString(3);
                    String[] r = m.get(key);
                    if (r == null) m.put(key, new String[]{rs.getString(1), rs.getString(2), shortType(rs.getString(3)),
                            nz(rs.getString(4)), nz(rs.getString(5)), nz(rs.getString(6)), nz(rs.getString(7)), ""});
                    else {
                        if (rs.getString(4) != null) r[3] += ", " + rs.getString(4);
                        if (rs.getString(6) != null) r[5] += ", " + rs.getString(6);
                    }
                }
            }
        }
        // CHECK 조건 (MariaDB 10.2+)
        try (PreparedStatement ps = c.prepareStatement(
                "SELECT TABLE_NAME, CONSTRAINT_NAME, CHECK_CLAUSE FROM information_schema.CHECK_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = ?")) {
            ps.setString(1, schema);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    String[] r = m.get(rs.getString(1) + "\u0001" + rs.getString(2) + "\u0001CHECK");
                    if (r != null) r[7] = nz(rs.getString(3));
                }
            }
        } catch (SQLException ignored) {
            // 오래된 버전엔 CHECK_CONSTRAINTS가 없어요
        }
        return new Table("제약조건", "제약조건 정의서", CON_HEAD, CON_W, numbered(new ArrayList<>(m.values())), 8);
    }

    private Table oraConstraints(Connection c, String owner) throws SQLException {
        Map<String, String[]> m = new LinkedHashMap<>();
        Map<String, String> notNullChecks = new HashMap<>();
        // SEARCH_CONDITION 은 LONG 이라 맨 뒤에서 순서대로 읽어요
        try (PreparedStatement ps = c.prepareStatement("""
                SELECT con.TABLE_NAME, con.CONSTRAINT_NAME, con.CONSTRAINT_TYPE, cc.COLUMN_NAME,
                       rcon.TABLE_NAME, rcc.COLUMN_NAME, con.DELETE_RULE, con.GENERATED, con.SEARCH_CONDITION
                  FROM ALL_CONSTRAINTS con
                  LEFT JOIN ALL_CONS_COLUMNS cc ON cc.OWNER = con.OWNER AND cc.CONSTRAINT_NAME = con.CONSTRAINT_NAME
                  LEFT JOIN ALL_CONSTRAINTS rcon ON rcon.OWNER = con.R_OWNER AND rcon.CONSTRAINT_NAME = con.R_CONSTRAINT_NAME
                  LEFT JOIN ALL_CONS_COLUMNS rcc ON rcc.OWNER = rcon.OWNER AND rcc.CONSTRAINT_NAME = rcon.CONSTRAINT_NAME
                                                AND rcc.POSITION = cc.POSITION
                 WHERE con.OWNER = ? AND con.CONSTRAINT_TYPE IN ('P','U','R','C') AND con.TABLE_NAME NOT LIKE 'BIN$%'
                 ORDER BY con.TABLE_NAME, DECODE(con.CONSTRAINT_TYPE,'P',1,'U',2,'R',3,4), con.CONSTRAINT_NAME, cc.POSITION""")) {
            ps.setString(1, owner);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    String table = rs.getString(1), name = rs.getString(2), ty = rs.getString(3), col = rs.getString(4);
                    String rTable = rs.getString(5), rCol = rs.getString(6), del = rs.getString(7), gen = rs.getString(8);
                    String cond = rs.getString(9);
                    // 이름 없이 자동으로 생긴 NOT NULL 체크는 테이블 정의서에 이미 있어서 빼요
                    if ("C".equals(ty) && "GENERATED NAME".equals(gen) && cond != null && cond.trim().toUpperCase(Locale.ROOT).endsWith("IS NOT NULL")) {
                        notNullChecks.put(name, table);
                        continue;
                    }
                    String key = table + "\u0001" + name;
                    String[] r = m.get(key);
                    String label = switch (ty) { case "P" -> "PK"; case "U" -> "UNIQUE"; case "R" -> "FK"; default -> "CHECK"; };
                    if (r == null) m.put(key, new String[]{table, name, label, nz(col), nz(rTable), nz(rCol),
                            "R".equals(ty) ? nz(del) : "", "C".equals(ty) ? nz(cond) : ""});
                    else {
                        if (col != null) r[3] += ", " + col;
                        if (rCol != null) r[5] += ", " + rCol;
                    }
                }
            }
        }
        return new Table("제약조건", "제약조건 정의서", CON_HEAD, CON_W, numbered(new ArrayList<>(m.values())), 8);
    }

    private static final String[] SEQ_HEAD = {"No", "이름", "종류", "최소값", "최대값", "증가값", "캐시", "순환", "현재(다음)값", "비고"};
    private static final int[] SEQ_W = {6, 32, 16, 12, 24, 8, 8, 6, 16, 30};

    private Table mySequences(Connection c, String schema) throws SQLException {
        List<String[]> rows = new ArrayList<>();
        List<String> seqs = new ArrayList<>();
        try (PreparedStatement ps = c.prepareStatement(
                "SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'SEQUENCE' ORDER BY TABLE_NAME")) {
            ps.setString(1, schema);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) seqs.add(rs.getString(1));
            }
        }
        for (String s : seqs) {
            try (Statement st = c.createStatement();
                 ResultSet rs = st.executeQuery("SELECT minimum_value, maximum_value, increment, cache_size, cycle_option, start_value FROM "
                         + DbType.MARIADB.quote(schema) + "." + DbType.MARIADB.quote(s))) {
                if (rs.next()) rows.add(new String[]{s, "SEQUENCE", rs.getString(1), rs.getString(2), rs.getString(3),
                        rs.getString(4), rs.getInt(5) == 1 ? "Y" : "N", "", "시작값 " + rs.getString(6)});
            } catch (SQLException e) {
                rows.add(new String[]{s, "SEQUENCE", "", "", "", "", "", "", "읽기 실패: " + e.getMessage()});
            }
        }
        // MariaDB는 시퀀스 대신 AUTO_INCREMENT를 많이 써서 같이 보여줘요
        try (PreparedStatement ps = c.prepareStatement("""
                SELECT t.TABLE_NAME, c.COLUMN_NAME, t.AUTO_INCREMENT
                  FROM information_schema.TABLES t
                  JOIN information_schema.COLUMNS c ON c.TABLE_SCHEMA = t.TABLE_SCHEMA AND c.TABLE_NAME = t.TABLE_NAME
                 WHERE t.TABLE_SCHEMA = ? AND c.EXTRA LIKE '%auto_increment%'
                 ORDER BY t.TABLE_NAME""")) {
            ps.setString(1, schema);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) rows.add(new String[]{rs.getString(1) + "." + rs.getString(2), "AUTO_INCREMENT",
                        "1", "", "1", "", "N", nz(rs.getString(3)), "테이블 자동 증가 컬럼"});
            }
        }
        return new Table("시퀀스", "시퀀스 정의서", SEQ_HEAD, SEQ_W, numbered(rows), -1);
    }

    private Table oraSequences(Connection c, String owner) throws SQLException {
        List<String[]> rows = new ArrayList<>();
        try (PreparedStatement ps = c.prepareStatement("""
                SELECT SEQUENCE_NAME, MIN_VALUE, MAX_VALUE, INCREMENT_BY, CACHE_SIZE, CYCLE_FLAG, LAST_NUMBER
                  FROM ALL_SEQUENCES WHERE SEQUENCE_OWNER = ? ORDER BY SEQUENCE_NAME""")) {
            ps.setString(1, owner);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    String name = rs.getString(1);
                    rows.add(new String[]{name, name.startsWith("ISEQ$$") ? "IDENTITY" : "SEQUENCE", rs.getString(2),
                            rs.getString(3), rs.getString(4), rs.getString(5), rs.getString(6), rs.getString(7),
                            name.startsWith("ISEQ$$") ? "IDENTITY 컬럼이 자동으로 만든 시퀀스" : "현재값은 캐시만큼 앞서 있을 수 있어요"});
                }
            }
        }
        return new Table("시퀀스", "시퀀스 정의서", SEQ_HEAD, SEQ_W, numbered(rows), -1);
    }

    private static final String[] VIEW_HEAD = {"No", "뷰 이름", "설명", "수정 가능", "SELECT 문"};
    private static final int[] VIEW_W = {6, 30, 30, 9, 100};

    private Table myViews(Connection c, String schema) throws SQLException {
        List<String[]> rows = new ArrayList<>();
        try (PreparedStatement ps = c.prepareStatement("""
                SELECT v.TABLE_NAME, t.TABLE_COMMENT, v.IS_UPDATABLE, v.VIEW_DEFINITION
                  FROM information_schema.VIEWS v
                  LEFT JOIN information_schema.TABLES t ON t.TABLE_SCHEMA = v.TABLE_SCHEMA AND t.TABLE_NAME = v.TABLE_NAME
                 WHERE v.TABLE_SCHEMA = ? ORDER BY v.TABLE_NAME""")) {
            ps.setString(1, schema);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) rows.add(new String[]{rs.getString(1), viewComment(rs.getString(2)),
                        "YES".equals(rs.getString(3)) ? "Y" : "N", clip(rs.getString(4))});
            }
        }
        return new Table("뷰", "뷰 정의서", VIEW_HEAD, VIEW_W, numbered(rows), 4);
    }

    private Table oraViews(Connection c, String owner) throws SQLException {
        List<String[]> rows = new ArrayList<>();
        // TEXT 는 LONG 이라 맨 뒤
        try (PreparedStatement ps = c.prepareStatement("""
                SELECT v.VIEW_NAME, tc.COMMENTS, v.TEXT
                  FROM ALL_VIEWS v
                  LEFT JOIN ALL_TAB_COMMENTS tc ON tc.OWNER = v.OWNER AND tc.TABLE_NAME = v.VIEW_NAME
                 WHERE v.OWNER = ? ORDER BY v.VIEW_NAME""")) {
            ps.setString(1, owner);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    String name = rs.getString(1), cm = rs.getString(2), text = rs.getString(3);
                    rows.add(new String[]{name, nz(cm), "", clip(text)});
                }
            }
        }
        return new Table("뷰", "뷰 정의서", VIEW_HEAD, VIEW_W, numbered(rows), 4);
    }

    private static final String[] PRG_HEAD = {"No", "이름", "종류", "대상 테이블", "파라미터", "반환", "상태", "줄 수", "생성", "최종 수정", "설명"};
    private static final int[] PRG_W = {6, 32, 12, 22, 44, 16, 8, 7, 18, 18, 30};
    private static final String[] SRC_HEAD = {"이름", "종류", "줄", "소스"};
    private static final int[] SRC_W = {30, 12, 6, 110};

    private List<Table> myPrograms(Connection c, String schema) throws SQLException {
        Map<String, String> params = new HashMap<>();
        try (PreparedStatement ps = c.prepareStatement("""
                SELECT SPECIFIC_NAME, PARAMETER_MODE, PARAMETER_NAME, DTD_IDENTIFIER
                  FROM information_schema.PARAMETERS WHERE SPECIFIC_SCHEMA = ? AND ORDINAL_POSITION > 0
                 ORDER BY SPECIFIC_NAME, ORDINAL_POSITION""")) {
            ps.setString(1, schema);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) params.merge(rs.getString(1),
                        (rs.getString(2) == null ? "" : rs.getString(2) + " ") + rs.getString(3) + " " + rs.getString(4), (a, b) -> a + ", " + b);
            }
        } catch (SQLException ignored) {
            // 권한이 없으면 파라미터는 비워요
        }
        List<String[]> list = new ArrayList<>(), src = new ArrayList<>();
        try (PreparedStatement ps = c.prepareStatement("""
                SELECT ROUTINE_NAME, ROUTINE_TYPE, DTD_IDENTIFIER, CREATED, LAST_ALTERED, ROUTINE_COMMENT, ROUTINE_DEFINITION
                  FROM information_schema.ROUTINES WHERE ROUTINE_SCHEMA = ? ORDER BY ROUTINE_TYPE, ROUTINE_NAME""")) {
            ps.setString(1, schema);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    String body = rs.getString(7);
                    int lines = addSource(src, rs.getString(1), rs.getString(2), body);
                    list.add(new String[]{rs.getString(1), rs.getString(2), "", nz(params.get(rs.getString(1))),
                            nz(rs.getString(3)), "", body == null ? "" : String.valueOf(lines),
                            ts(rs.getString(4)), ts(rs.getString(5)), body == null ? "소스 권한 없음 · " + nz(rs.getString(6)) : nz(rs.getString(6))});
                }
            }
        }
        try (PreparedStatement ps = c.prepareStatement("""
                SELECT TRIGGER_NAME, ACTION_TIMING, EVENT_MANIPULATION, EVENT_OBJECT_TABLE, CREATED, ACTION_STATEMENT
                  FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ? ORDER BY TRIGGER_NAME""")) {
            ps.setString(1, schema);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    int lines = addSource(src, rs.getString(1), "TRIGGER", rs.getString(6));
                    list.add(new String[]{rs.getString(1), "TRIGGER", rs.getString(4), rs.getString(2) + " " + rs.getString(3),
                            "", "", String.valueOf(lines), ts(rs.getString(5)), "", ""});
                }
            }
        }
        return List.of(new Table("프로그램 목록", "프로그램(프로시저·함수·트리거) 정의서", PRG_HEAD, PRG_W, numbered(list), -1),
                new Table("프로그램 소스", "프로그램 소스", SRC_HEAD, SRC_W, src, 3));
    }

    private List<Table> oraPrograms(Connection c, String owner) throws SQLException {
        Map<String, String> params = new HashMap<>(), returns = new HashMap<>(), trgTable = new HashMap<>(), trgEvent = new HashMap<>();
        try (PreparedStatement ps = c.prepareStatement("""
                SELECT NVL2(PACKAGE_NAME, PACKAGE_NAME || '.', '') || OBJECT_NAME, ARGUMENT_NAME, IN_OUT, DATA_TYPE, POSITION
                  FROM ALL_ARGUMENTS WHERE OWNER = ? AND DATA_LEVEL = 0
                 ORDER BY PACKAGE_NAME, OBJECT_NAME, OVERLOAD, POSITION""")) {
            ps.setString(1, owner);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    String key = rs.getString(1);
                    if (rs.getInt(5) == 0 && rs.getString(2) == null) returns.put(key, rs.getString(4));
                    else params.merge(key, rs.getString(3) + " " + nz(rs.getString(2)) + " " + nz(rs.getString(4)), (a, b) -> a + ", " + b);
                }
            }
        } catch (SQLException ignored) {
            // 파라미터 정보 권한이 없으면 비워요
        }
        try (PreparedStatement ps = c.prepareStatement(
                "SELECT TRIGGER_NAME, TABLE_NAME, TRIGGER_TYPE, TRIGGERING_EVENT FROM ALL_TRIGGERS WHERE OWNER = ?")) {
            ps.setString(1, owner);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    trgTable.put(rs.getString(1), nz(rs.getString(2)));
                    trgEvent.put(rs.getString(1), nz(rs.getString(3)) + " " + nz(rs.getString(4)));
                }
            }
        } catch (SQLException ignored) {
            // 없으면 비워요
        }
        Map<String, List<String>> source = new LinkedHashMap<>();
        try (PreparedStatement ps = c.prepareStatement(
                "SELECT NAME, TYPE, TEXT FROM ALL_SOURCE WHERE OWNER = ? ORDER BY NAME, TYPE, LINE")) {
            ps.setString(1, owner);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) source.computeIfAbsent(rs.getString(1) + "\u0001" + rs.getString(2), k -> new ArrayList<>())
                        .add(nz(rs.getString(3)).replaceAll("[\\r\\n]+$", ""));
            }
        }
        List<String[]> list = new ArrayList<>(), src = new ArrayList<>();
        DateTimeFormatter f = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");
        try (PreparedStatement ps = c.prepareStatement("""
                SELECT OBJECT_NAME, OBJECT_TYPE, STATUS, CREATED, LAST_DDL_TIME
                  FROM ALL_OBJECTS
                 WHERE OWNER = ? AND OBJECT_TYPE IN ('PROCEDURE','FUNCTION','PACKAGE','PACKAGE BODY','TRIGGER','TYPE','TYPE BODY')
                 ORDER BY DECODE(OBJECT_TYPE,'PACKAGE',1,'PACKAGE BODY',2,'PROCEDURE',3,'FUNCTION',4,'TRIGGER',5,6), OBJECT_NAME""")) {
            ps.setString(1, owner);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    String name = rs.getString(1), type = rs.getString(2);
                    List<String> lines = source.getOrDefault(name + "\u0001" + type, List.of());
                    int i = 0;
                    for (String l : lines) src.add(new String[]{name, type, String.valueOf(++i), l});
                    Timestamp cr = rs.getTimestamp(4), up = rs.getTimestamp(5);
                    list.add(new String[]{name, type, nz(trgTable.get(name)),
                            type.equals("TRIGGER") ? nz(trgEvent.get(name)) : nz(params.get(name)),
                            nz(returns.get(name)), rs.getString(3), lines.isEmpty() ? "" : String.valueOf(lines.size()),
                            cr == null ? "" : cr.toLocalDateTime().format(f), up == null ? "" : up.toLocalDateTime().format(f),
                            lines.isEmpty() ? "소스 권한 없음" : ""});
                }
            }
        }
        return List.of(new Table("프로그램 목록", "프로그램(프로시저·함수·트리거·패키지) 정의서", PRG_HEAD, PRG_W, numbered(list), -1),
                new Table("프로그램 소스", "프로그램 소스", SRC_HEAD, SRC_W, src, 3));
    }

    // ------------------------------------------------------------------ 엑셀

    private void writeSheet(XSSFWorkbook wb, DefinitionExcelWriter.Styles st, Model.DbProduct db, Table t) {
        Sheet s = wb.createSheet(t.sheet());
        Row r0 = s.createRow(0);
        cell(r0, 0, t.title(), st.title);
        Row r1 = s.createRow(1);
        cell(r1, 0, db.product() + " " + db.version() + " · 스키마 " + db.schema() + " · " + t.rows().size() + "건 · 생성 "
                + LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")), st.muted);
        Row hr = s.createRow(3);
        for (int i = 0; i < t.head().length; i++) {
            cell(hr, i, t.head()[i], st.head);
            s.setColumnWidth(i, Math.min(255, t.width()[i]) * 256);
        }
        int r = 4;
        for (String[] row : t.rows()) {
            Row x = s.createRow(r++);
            for (int i = 0; i < t.head().length; i++) {
                String v = i < row.length ? row[i] : "";
                cell(x, i, v, i == t.wrapCol() ? st.wrap : st.body);
            }
        }
        if (t.rows().isEmpty()) {
            Row x = s.createRow(r);
            cell(x, 0, "해당 객체가 없어요.", st.muted);
        }
        s.createFreezePane(0, 4);
        s.setAutoFilter(new org.apache.poi.ss.util.CellRangeAddress(3, Math.max(3, r - 1), 0, t.head().length - 1));
    }

    private static void cell(Row r, int c, String v, CellStyle st) {
        Cell cell = r.createCell(c);
        cell.setCellValue(v == null ? "" : v);
        cell.setCellStyle(st);
    }

    // ------------------------------------------------------------------ 작은 도우미

    private static List<String[]> numbered(List<String[]> rows) {
        List<String[]> out = new ArrayList<>(rows.size());
        int i = 0;
        for (String[] r : rows) {
            String[] x = new String[r.length + 1];
            x[0] = String.valueOf(++i);
            System.arraycopy(r, 0, x, 1, r.length);
            out.add(x);
        }
        return out;
    }

    private static int addSource(List<String[]> src, String name, String type, String body) {
        if (body == null) return 0;
        String[] lines = body.split("\\r?\\n", -1);
        int i = 0;
        for (String l : lines) src.add(new String[]{name, type, String.valueOf(++i), l});
        return lines.length;
    }

    private static String shortType(String t) {
        return switch (t) { case "PRIMARY KEY" -> "PK"; case "FOREIGN KEY" -> "FK"; default -> t; };
    }

    /** MariaDB는 뷰 설명 칸에 'VIEW'라고 넣어둬요 */
    private static String viewComment(String c) {
        return c == null || c.equalsIgnoreCase("VIEW") ? "" : c;
    }

    /** 엑셀 셀 한 칸은 32,767자까지예요 */
    private static String clip(String s) {
        if (s == null) return "";
        return s.length() > 32000 ? s.substring(0, 32000) + "\n… (길어서 잘랐어요)" : s;
    }

    private static String ts(String s) {
        return s == null ? "" : s.length() > 16 ? s.substring(0, 16) : s;
    }

    private static String nz(String s) {
        return s == null ? "" : s;
    }

    private Model.DbProduct product(Connection conn, ConnInfo c) throws SQLException {
        DatabaseMetaData md = conn.getMetaData();
        return new Model.DbProduct(md.getDatabaseProductName(), md.getDatabaseProductVersion(),
                md.getDriverName() + " " + md.getDriverVersion(), c.url(), c.schemaOrDefault());
    }
}
