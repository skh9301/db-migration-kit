package com.pange.dbtool;

import java.sql.*;
import java.util.*;

/** SQL Server: sys 카탈로그 뷰에서 읽어요 (설명은 MS_Description 확장 속성) */
public class MssqlReader implements SchemaReader {

    private static final Set<String> LEN_TYPES = Set.of("varchar", "char", "varbinary", "binary");
    private static final Set<String> NLEN_TYPES = Set.of("nvarchar", "nchar");
    private static final Set<String> NUM_TYPES = Set.of("decimal", "numeric");
    private static final Set<String> SCALE_TIME = Set.of("datetime2", "datetimeoffset", "time");

    @Override
    public List<Model.TableInfo> tables(Connection conn, String schema) throws SQLException {
        List<Model.TableInfo> out = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement("""
                SELECT t.name,
                       CAST(ep.value AS NVARCHAR(4000)),
                       (SELECT SUM(p.rows) FROM sys.partitions p WHERE p.object_id = t.object_id AND p.index_id IN (0, 1)),
                       (SELECT CAST(SUM(a.total_pages) * 8 / 1024.0 AS DECIMAL(18, 2))
                          FROM sys.partitions p JOIN sys.allocation_units a ON a.container_id = p.partition_id
                         WHERE p.object_id = t.object_id)
                  FROM sys.tables t
                  JOIN sys.schemas s ON s.schema_id = t.schema_id
                  LEFT JOIN sys.extended_properties ep
                         ON ep.major_id = t.object_id AND ep.minor_id = 0 AND ep.class = 1 AND ep.name = 'MS_Description'
                 WHERE s.name = ? AND t.is_ms_shipped = 0
                 ORDER BY t.name""")) {
            ps.setString(1, schema);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    long rows = rs.getLong(3);
                    Long r = rs.wasNull() ? null : rows;
                    double mb = rs.getDouble(4);
                    out.add(new Model.TableInfo(rs.getString(1), rs.getString(2), r, rs.wasNull() ? null : mb, null));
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
        Map<String, List<Model.ColumnInfo>> cols = new LinkedHashMap<>();
        try (PreparedStatement ps = conn.prepareStatement("""
                SELECT t.name, c.column_id, c.name, ty.name, c.max_length, c.precision, c.scale, c.is_nullable,
                       dc.definition, CAST(ep.value AS NVARCHAR(4000)), c.is_identity,
                       (SELECT ic.key_ordinal FROM sys.indexes i JOIN sys.index_columns ic
                                ON ic.object_id = i.object_id AND ic.index_id = i.index_id
                         WHERE i.object_id = t.object_id AND i.is_primary_key = 1 AND ic.column_id = c.column_id)
                  FROM sys.columns c
                  JOIN sys.tables t ON t.object_id = c.object_id
                  JOIN sys.schemas s ON s.schema_id = t.schema_id
                  JOIN sys.types ty ON ty.user_type_id = c.user_type_id
                  LEFT JOIN sys.default_constraints dc ON dc.object_id = c.default_object_id
                  LEFT JOIN sys.extended_properties ep
                         ON ep.major_id = c.object_id AND ep.minor_id = c.column_id AND ep.class = 1 AND ep.name = 'MS_Description'
                 WHERE s.name = ?
                 ORDER BY t.name, c.column_id""")) {
            ps.setString(1, schema);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    String tn = rs.getString(1);
                    if (!tables.containsKey(tn)) continue;
                    String ty = rs.getString(4).toLowerCase(Locale.ROOT);
                    int maxLen = rs.getInt(5), prec = rs.getInt(6), sc = rs.getInt(7);
                    String type = ty.toUpperCase(Locale.ROOT), len = "", scale = "";
                    if (LEN_TYPES.contains(ty)) len = maxLen < 0 ? "MAX" : String.valueOf(maxLen);
                    else if (NLEN_TYPES.contains(ty)) len = maxLen < 0 ? "MAX" : String.valueOf(maxLen / 2);
                    else if (NUM_TYPES.contains(ty)) { len = String.valueOf(prec); if (sc > 0) scale = String.valueOf(sc); }
                    else if (SCALE_TIME.contains(ty) && sc != 7) type += "(" + sc + ")";
                    int pkSeq = rs.getInt(12);
                    boolean pk = !rs.wasNull();
                    boolean ident = rs.getBoolean(11);
                    cols.computeIfAbsent(tn, k -> new ArrayList<>()).add(new Model.ColumnInfo(
                            rs.getInt(2), rs.getString(3), rs.getString(10), type, len, scale,
                            rs.getBoolean(8), pk, pk ? pkSeq : 0, cleanDefault(rs.getString(9)), ident, ident ? "identity" : ""));
                }
            }
        }
        List<Model.TableDetail> out = new ArrayList<>();
        for (Model.TableInfo t : tables.values()) out.add(new Model.TableDetail(t, cols.getOrDefault(t.name(), List.of())));
        return out;
    }

    /** SQL Server는 기본값을 ((0)), ('A'), (getdate()) 처럼 괄호로 감싸 돌려줘요 */
    static String cleanDefault(String d) {
        if (d == null) return "";
        String v = d.trim();
        while (v.startsWith("(") && v.endsWith(")") && balanced(v.substring(1, v.length() - 1))) v = v.substring(1, v.length() - 1).trim();
        if (v.startsWith("N'")) v = v.substring(1);
        if (v.equalsIgnoreCase("getdate()") || v.equalsIgnoreCase("sysdatetime()")) return "CURRENT_TIMESTAMP";
        return v;
    }

    private static boolean balanced(String s) {
        int depth = 0;
        boolean q = false;
        for (char c : s.toCharArray()) {
            if (c == '\'') q = !q;
            if (q) continue;
            if (c == '(') depth++;
            if (c == ')' && --depth < 0) return false;
        }
        return depth == 0;
    }
}
