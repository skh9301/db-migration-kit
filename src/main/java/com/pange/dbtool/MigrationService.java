package com.pange.dbtool;

import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.BigInteger;
import java.sql.*;
import java.util.*;

/**
 * 대상 DB에 쓰는 일: DDL 실행, 데이터 복사.
 * 화면에서 사용자가 미리보기를 보고 확인을 누른 다음에만 불려요.
 */
@Service
public class MigrationService {

    private final DriverLoader drivers;

    public MigrationService(DriverLoader drivers) {
        this.drivers = drivers;
    }

    public record StmtResult(int no, String sql, boolean ok, String message, long ms) {}

    /** 문장을 하나씩 실행해요. 하나가 실패해도 나머지는 계속 실행하고 결과를 모아서 돌려줘요. */
    public List<StmtResult> execute(ConnInfo target, List<String> statements) throws SQLException {
        List<StmtResult> out = new ArrayList<>();
        try (Connection conn = drivers.connect(target, false)) {
            conn.setAutoCommit(true); // DDL은 어차피 바로 확정돼요
            int no = 0;
            for (String raw : statements) {
                String sql = raw.trim();
                while (sql.endsWith(";")) sql = sql.substring(0, sql.length() - 1).trim();
                if (sql.isEmpty()) continue;
                no++;
                long t = System.currentTimeMillis();
                try (Statement st = conn.createStatement()) {
                    st.execute(sql);
                    out.add(new StmtResult(no, preview(sql), true, "성공", System.currentTimeMillis() - t));
                } catch (SQLException e) {
                    out.add(new StmtResult(no, preview(sql), false, e.getMessage(), System.currentTimeMillis() - t));
                }
            }
        }
        return out;
    }

    public record CopyResult(String table, String targetTable, long sourceRows, long inserted, boolean ok,
                             String message, List<String> skippedColumns, long ms) {}

    /**
     * 원본 테이블의 데이터를 대상 테이블로 복사해요.
     * 컬럼은 이름으로 맞추고(대소문자 무시), 대상에 없는 컬럼은 건너뛰어요.
     */
    public List<CopyResult> copy(ConnInfo source, ConnInfo target, List<String> tables,
                                 boolean deleteFirst, int batchSize, long maxRows) throws SQLException {
        int batch = batchSize > 0 ? Math.min(batchSize, 10000) : 1000;
        List<CopyResult> out = new ArrayList<>();
        try (Connection src = drivers.connect(source, true);
             Connection dst = drivers.connect(target, false)) {
            String srcSchema = source.schemaOrDefault();
            String dstSchema = target.schemaOrDefault();
            Map<String, String> dstTables = tableNames(dst, target.type(), dstSchema);
            for (String table : tables) {
                long t0 = System.currentTimeMillis();
                String dstTable = dstTables.get(table.toUpperCase(Locale.ROOT));
                if (dstTable == null) {
                    out.add(new CopyResult(table, null, 0, 0, false,
                            "대상 DB에 테이블이 없어요. 먼저 '테이블 만들기'를 실행하세요.", List.of(), 0));
                    continue;
                }
                try {
                    out.add(copyOne(src, source.type(), srcSchema, table, dst, target.type(), dstSchema, dstTable,
                            deleteFirst, batch, maxRows, t0));
                } catch (SQLException e) {
                    try { dst.rollback(); } catch (SQLException ignored) { }
                    out.add(new CopyResult(table, dstTable, 0, 0, false, e.getMessage(), List.of(), System.currentTimeMillis() - t0));
                }
            }
        }
        return out;
    }

    private CopyResult copyOne(Connection src, DbType srcType, String srcSchema, String table,
                               Connection dst, DbType dstType, String dstSchema, String dstTable,
                               boolean deleteFirst, int batch, long maxRows, long t0) throws SQLException {
        // 대상 컬럼 (대문자 이름 → 실제 이름)
        Map<String, String> dstCols = new LinkedHashMap<>();
        Map<String, Integer> dstTypes = new HashMap<>();
        try (ResultSet rs = dst.getMetaData().getColumns(catalog(dstType, dstSchema), schema(dstType, dstSchema), dstTable, null)) {
            while (rs.next()) {
                String n = rs.getString("COLUMN_NAME");
                dstCols.put(n.toUpperCase(Locale.ROOT), n);
                dstTypes.put(n, rs.getInt("DATA_TYPE"));
            }
        }
        String fromSql = "SELECT * FROM " + qualified(srcType, srcSchema, table);
        try (Statement st = src.createStatement()) {
            st.setFetchSize(1000); // 1000건씩 끊어서 받아요
            if (maxRows > 0) st.setMaxRows((int) Math.min(maxRows, Integer.MAX_VALUE));
            try (ResultSet rs = st.executeQuery(fromSql)) {
                ResultSetMetaData md = rs.getMetaData();
                List<Integer> idx = new ArrayList<>();
                List<String> names = new ArrayList<>();
                List<String> skipped = new ArrayList<>();
                for (int i = 1; i <= md.getColumnCount(); i++) {
                    String col = md.getColumnLabel(i);
                    String d = dstCols.get(col.toUpperCase(Locale.ROOT));
                    if (d == null) skipped.add(col);
                    else { idx.add(i); names.add(d); }
                }
                if (idx.isEmpty()) {
                    return new CopyResult(table, dstTable, 0, 0, false, "이름이 맞는 컬럼이 하나도 없어요.", skipped, System.currentTimeMillis() - t0);
                }
                String insert = "INSERT INTO " + qualified(dstType, dstSchema, dstTable) + " ("
                        + String.join(", ", names.stream().map(dstType::quote).toList()) + ") VALUES ("
                        + String.join(", ", Collections.nCopies(names.size(), "?")) + ")";
                dst.setAutoCommit(false);
                if (deleteFirst) {
                    try (Statement del = dst.createStatement()) {
                        del.executeUpdate("DELETE FROM " + qualified(dstType, dstSchema, dstTable));
                    }
                }
                long read = 0, inserted = 0;
                try (PreparedStatement ps = dst.prepareStatement(insert)) {
                    int pending = 0;
                    while (rs.next()) {
                        read++;
                        for (int k = 0; k < idx.size(); k++) {
                            int i = idx.get(k);
                            Object v = read(rs, i, md.getColumnType(i));
                            int dt = dstTypes.getOrDefault(names.get(k), Types.VARCHAR);
                            if (v == null) ps.setNull(k + 1, dt);
                            else ps.setObject(k + 1, fit(v, dt));
                        }
                        ps.addBatch();
                        if (++pending >= batch) {
                            inserted += sum(ps.executeBatch(), pending);
                            dst.commit();
                            pending = 0;
                        }
                    }
                    if (pending > 0) {
                        inserted += sum(ps.executeBatch(), pending);
                        dst.commit();
                    }
                }
                dst.setAutoCommit(true);
                String msg = "복사 완료" + (maxRows > 0 && read >= maxRows ? " (최대 " + maxRows + "건까지만)" : "");
                return new CopyResult(table, dstTable, read, inserted, true, msg, skipped, System.currentTimeMillis() - t0);
            }
        }
    }

    /** DB마다 돌려주는 자바 타입이 달라서, 대상 DB가 받기 쉬운 표준 타입으로 읽어요 */
    private static Object read(ResultSet rs, int i, int type) throws SQLException {
        Object v;
        switch (type) {
            case Types.DATE, Types.TIMESTAMP, Types.TIMESTAMP_WITH_TIMEZONE -> v = rs.getTimestamp(i);
            case Types.TIME, Types.TIME_WITH_TIMEZONE -> v = rs.getTime(i);
            case Types.CLOB, Types.NCLOB, Types.LONGVARCHAR, Types.LONGNVARCHAR -> v = rs.getString(i);
            case Types.BLOB, Types.LONGVARBINARY, Types.VARBINARY, Types.BINARY -> v = rs.getBytes(i);
            case Types.NUMERIC, Types.DECIMAL, Types.BIGINT -> v = rs.getBigDecimal(i);
            case Types.BIT, Types.BOOLEAN -> {
                boolean b = rs.getBoolean(i);
                v = rs.wasNull() ? null : (b ? 1 : 0);
            }
            default -> v = rs.getObject(i);
        }
        if (rs.wasNull()) return null;
        if (v instanceof BigInteger bi) return new BigDecimal(bi);
        return v;
    }

    /** 대상 컬럼 타입에 맞게 살짝 바꿔요 (예: 0/1 → PostgreSQL BOOLEAN, 숫자 → 문자 컬럼) */
    private static Object fit(Object v, int dstType) {
        if ((dstType == Types.BOOLEAN || dstType == Types.BIT) && v instanceof Number n) return n.intValue() != 0;
        if ((dstType == Types.BOOLEAN || dstType == Types.BIT) && v instanceof String s) return s.equals("1") || s.equalsIgnoreCase("Y") || s.equalsIgnoreCase("true");
        if ((dstType == Types.VARCHAR || dstType == Types.CHAR || dstType == Types.NVARCHAR || dstType == Types.NCHAR) && !(v instanceof String)) {
            if (v instanceof BigDecimal b) return b.toPlainString();
            if (v instanceof Boolean b) return b ? "1" : "0";
            if (!(v instanceof byte[])) return String.valueOf(v);
        }
        return v;
    }

    private static long sum(int[] counts, int pending) {
        long n = 0;
        for (int c : counts) n += c >= 0 ? c : 0;
        // 일부 드라이버는 SUCCESS_NO_INFO(-2)를 돌려줘요. 그때는 보낸 건수로 셈해요
        return n == 0 && counts.length > 0 && counts[0] == Statement.SUCCESS_NO_INFO ? pending : n;
    }

    private static Map<String, String> tableNames(Connection c, DbType type, String schema) throws SQLException {
        Map<String, String> m = new HashMap<>();
        try (ResultSet rs = c.getMetaData().getTables(catalog(type, schema), schema(type, schema), "%", new String[]{"TABLE"})) {
            while (rs.next()) m.put(rs.getString("TABLE_NAME").toUpperCase(Locale.ROOT), rs.getString("TABLE_NAME"));
        }
        return m;
    }

    private static String catalog(DbType t, String schema) { return t.metaCatalog(schema); }

    private static String schema(DbType t, String schema) { return t.metaSchema(schema); }

    private static String qualified(DbType t, String schema, String table) {
        return t.quote(t.normSchema(schema)) + "." + t.quote(table);
    }

    private static String preview(String sql) {
        String one = sql.replaceAll("\\s+", " ");
        return one.length() > 160 ? one.substring(0, 160) + " …" : one;
    }
}
