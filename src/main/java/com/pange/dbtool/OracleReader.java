package com.pange.dbtool;

import java.sql.*;
import java.util.*;

/** Oracle / Tibero: ALL_* 딕셔너리 뷰에서 읽어요 (Tibero도 같은 이름의 뷰를 제공해요) */
public class OracleReader implements SchemaReader {

    private static final Set<String> LEN_TYPES = Set.of("VARCHAR2", "VARCHAR", "NVARCHAR2", "CHAR", "NCHAR", "RAW");

    @Override
    public List<Model.TableInfo> tables(Connection conn, String schema) throws SQLException {
        String sql = """
                SELECT t.TABLE_NAME, c.COMMENTS, t.NUM_ROWS
                  FROM ALL_TABLES t
                  LEFT JOIN ALL_TAB_COMMENTS c ON c.OWNER = t.OWNER AND c.TABLE_NAME = t.TABLE_NAME
                 WHERE t.OWNER = ?
                 ORDER BY t.TABLE_NAME""";
        List<Model.TableInfo> out = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setString(1, schema.toUpperCase(Locale.ROOT));
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    long n = rs.getLong(3);
                    out.add(new Model.TableInfo(rs.getString(1), rs.getString(2), rs.wasNull() ? null : n, null, null));
                }
            }
        }
        return out;
    }

    @Override
    public List<Model.TableDetail> details(Connection conn, String schema, List<String> wanted) throws SQLException {
        String owner = schema.toUpperCase(Locale.ROOT);
        Map<String, Model.TableInfo> tables = new LinkedHashMap<>();
        for (Model.TableInfo t : tables(conn, owner)) {
            if (wanted == null || wanted.isEmpty() || wanted.contains(t.name())) tables.put(t.name(), t);
        }
        Map<String, Integer> pk = new HashMap<>();
        try (PreparedStatement ps = conn.prepareStatement("""
                SELECT acc.TABLE_NAME, acc.COLUMN_NAME, acc.POSITION
                  FROM ALL_CONSTRAINTS ac
                  JOIN ALL_CONS_COLUMNS acc ON acc.OWNER = ac.OWNER AND acc.CONSTRAINT_NAME = ac.CONSTRAINT_NAME
                 WHERE ac.OWNER = ? AND ac.CONSTRAINT_TYPE = 'P'""")) {
            ps.setString(1, owner);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) pk.put(rs.getString(1) + "." + rs.getString(2), rs.getInt(3));
            }
        }
        Map<String, List<Model.ColumnInfo>> cols = new LinkedHashMap<>();
        // DATA_DEFAULT 는 LONG 타입이라 SELECT 목록 맨 뒤에 두고 순서대로 읽어야 해요
        try (PreparedStatement ps = conn.prepareStatement("""
                SELECT c.TABLE_NAME, c.COLUMN_NAME, c.COLUMN_ID, c.DATA_TYPE, c.DATA_LENGTH, c.CHAR_LENGTH,
                       c.CHAR_USED, c.DATA_PRECISION, c.DATA_SCALE, c.NULLABLE, cc.COMMENTS, c.DATA_DEFAULT
                  FROM ALL_TAB_COLUMNS c
                  LEFT JOIN ALL_COL_COMMENTS cc
                         ON cc.OWNER = c.OWNER AND cc.TABLE_NAME = c.TABLE_NAME AND cc.COLUMN_NAME = c.COLUMN_NAME
                 WHERE c.OWNER = ?
                 ORDER BY c.TABLE_NAME, c.COLUMN_ID""")) {
            ps.setString(1, owner);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    String tn = rs.getString(1);
                    String colName = rs.getString(2);
                    int colId = rs.getInt(3);
                    String dt = rs.getString(4);
                    long dataLen = rs.getLong(5);
                    long charLen = rs.getLong(6);
                    String charUsed = rs.getString(7);
                    int precV = rs.getInt(8);
                    Integer prec = rs.wasNull() ? null : precV;
                    int sclV = rs.getInt(9);
                    Integer scl = rs.wasNull() ? null : sclV;
                    String nullable = rs.getString(10);
                    String comment = rs.getString(11);
                    String def = rs.getString(12);
                    if (!tables.containsKey(tn)) continue;
                    String type = dt, len = "", scale = "";
                    if (LEN_TYPES.contains(dt)) {
                        len = String.valueOf("C".equals(charUsed) && charLen > 0 ? charLen : dataLen);
                        if ("C".equals(charUsed) && (dt.equals("VARCHAR2") || dt.equals("CHAR"))) len += " CHAR";
                    } else if (dt.equals("NUMBER")) {
                        if (prec != null) {
                            len = String.valueOf(prec);
                            if (scl != null && scl != 0) scale = String.valueOf(scl);
                        } else if (scl != null && scl == 0) {
                            len = "38"; // INTEGER 로 만든 컬럼
                        }
                    }
                    Integer pkSeq = pk.get(tn + "." + colName);
                    cols.computeIfAbsent(tn, k -> new ArrayList<>()).add(new Model.ColumnInfo(
                            colId, colName, comment, type, len, scale,
                            "Y".equals(nullable), pkSeq != null, pkSeq == null ? 0 : pkSeq,
                            def == null ? "" : def.trim(), false, ""));
                }
            }
        }
        List<Model.TableDetail> out = new ArrayList<>();
        for (Model.TableInfo t : tables.values()) out.add(new Model.TableDetail(t, cols.getOrDefault(t.name(), List.of())));
        return out;
    }
}
