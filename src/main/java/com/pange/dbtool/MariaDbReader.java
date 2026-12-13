package com.pange.dbtool;

import java.sql.*;
import java.util.*;

/** MariaDB / MySQL: information_schema 에서 읽어요 */
public class MariaDbReader implements SchemaReader {

    private static final Set<String> LEN_TYPES = Set.of("varchar", "char", "varbinary", "binary", "bit");
    private static final Set<String> NUM_TYPES = Set.of("decimal", "numeric");
    private static final Set<String> TIME_TYPES = Set.of("datetime", "timestamp", "time");

    @Override
    public List<Model.TableInfo> tables(Connection conn, String schema) throws SQLException {
        String sql = """
                SELECT TABLE_NAME, TABLE_COMMENT, TABLE_ROWS,
                       ROUND((DATA_LENGTH + INDEX_LENGTH) / 1024 / 1024, 2) AS SIZE_MB, ENGINE
                  FROM information_schema.TABLES
                 WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE'
                 ORDER BY TABLE_NAME""";
        List<Model.TableInfo> out = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setString(1, schema);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    out.add(new Model.TableInfo(rs.getString(1), rs.getString(2),
                            nullableLong(rs, 3), nullableDouble(rs, 4), rs.getString(5)));
                }
            }
        }
        return out;
    }

    @Override
    public List<Model.TableDetail> details(Connection conn, String schema, List<String> wanted) throws SQLException {
        Map<String, Model.TableInfo> tables = new LinkedHashMap<>();
        for (Model.TableInfo t : tables(conn, schema)) {
            if (wanted == null || wanted.isEmpty() || wanted.contains(t.name())) tables.put(t.name(), t);
        }
        // PK 순서
        Map<String, Integer> pk = new HashMap<>();
        try (PreparedStatement ps = conn.prepareStatement("""
                SELECT TABLE_NAME, COLUMN_NAME, ORDINAL_POSITION
                  FROM information_schema.KEY_COLUMN_USAGE
                 WHERE TABLE_SCHEMA = ? AND CONSTRAINT_NAME = 'PRIMARY'""")) {
            ps.setString(1, schema);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) pk.put(rs.getString(1) + "." + rs.getString(2), rs.getInt(3));
            }
        }
        Map<String, List<Model.ColumnInfo>> cols = new LinkedHashMap<>();
        try (PreparedStatement ps = conn.prepareStatement("""
                SELECT TABLE_NAME, COLUMN_NAME, ORDINAL_POSITION, DATA_TYPE, COLUMN_TYPE,
                       CHARACTER_MAXIMUM_LENGTH, NUMERIC_PRECISION, NUMERIC_SCALE, DATETIME_PRECISION,
                       IS_NULLABLE, COLUMN_DEFAULT, EXTRA, COLUMN_COMMENT
                  FROM information_schema.COLUMNS
                 WHERE TABLE_SCHEMA = ?
                 ORDER BY TABLE_NAME, ORDINAL_POSITION""")) {
            ps.setString(1, schema);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    String tn = rs.getString("TABLE_NAME");
                    if (!tables.containsKey(tn)) continue;
                    String dt = rs.getString("DATA_TYPE").toLowerCase(Locale.ROOT);
                    String colType = rs.getString("COLUMN_TYPE");
                    String type = dt.toUpperCase(Locale.ROOT);
                    String len = "", scale = "";
                    if (dt.equals("enum") || dt.equals("set")) {
                        type = colType.replaceFirst("(?i)^(enum|set)", dt.toUpperCase(Locale.ROOT));
                    } else if (LEN_TYPES.contains(dt)) {
                        long l = rs.getLong("CHARACTER_MAXIMUM_LENGTH");
                        if (dt.equals("bit")) l = rs.getLong("NUMERIC_PRECISION");
                        len = String.valueOf(l);
                    } else if (NUM_TYPES.contains(dt)) {
                        len = String.valueOf(rs.getLong("NUMERIC_PRECISION"));
                        int s = rs.getInt("NUMERIC_SCALE");
                        if (s > 0) scale = String.valueOf(s);
                    } else if (TIME_TYPES.contains(dt)) {
                        int p = rs.getInt("DATETIME_PRECISION");
                        if (p > 0) type = type + "(" + p + ")";
                    }
                    if (colType.toLowerCase(Locale.ROOT).contains("unsigned")) type += " UNSIGNED";

                    String extra = Optional.ofNullable(rs.getString("EXTRA")).orElse("");
                    String def = cleanDefault(rs.getString("COLUMN_DEFAULT"));
                    Integer pkSeq = pk.get(tn + "." + rs.getString("COLUMN_NAME"));
                    cols.computeIfAbsent(tn, k -> new ArrayList<>()).add(new Model.ColumnInfo(
                            rs.getInt("ORDINAL_POSITION"),
                            rs.getString("COLUMN_NAME"),
                            rs.getString("COLUMN_COMMENT"),
                            type, len, scale,
                            "YES".equalsIgnoreCase(rs.getString("IS_NULLABLE")),
                            pkSeq != null, pkSeq == null ? 0 : pkSeq,
                            def,
                            extra.toLowerCase(Locale.ROOT).contains("auto_increment"),
                            extra));
                }
            }
        }
        List<Model.TableDetail> out = new ArrayList<>();
        for (Model.TableInfo t : tables.values()) out.add(new Model.TableDetail(t, cols.getOrDefault(t.name(), List.of())));
        return out;
    }

    private static Long nullableLong(ResultSet rs, int i) throws SQLException {
        long v = rs.getLong(i);
        return rs.wasNull() ? null : v;
    }

    private static Double nullableDouble(ResultSet rs, int i) throws SQLException {
        double v = rs.getDouble(i);
        return rs.wasNull() ? null : v;
    }

    /** MariaDB 10.2.7+ 는 기본값을 'abc', NULL, current_timestamp() 처럼 SQL 모양으로 돌려줘요 */
    static String cleanDefault(String d) {
        if (d == null) return "";
        String v = d.trim();
        if (v.equalsIgnoreCase("NULL")) return "";
        if (v.equalsIgnoreCase("current_timestamp()") || v.equalsIgnoreCase("current_timestamp")) return "CURRENT_TIMESTAMP";
        if (v.matches("(?i)b'[01]+'")) return String.valueOf(Long.parseLong(v.substring(2, v.length() - 1), 2)); // BIT 기본값 b'0'
        return v;
    }
}
