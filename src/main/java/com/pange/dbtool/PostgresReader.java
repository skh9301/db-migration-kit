package com.pange.dbtool;

import java.sql.*;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** PostgreSQL: pg_catalog 에서 읽어요 (주석은 COMMENT ON 으로 단 것) */
public class PostgresReader implements SchemaReader {

    private static final Map<String, String> NAMES = Map.ofEntries(
            Map.entry("character varying", "VARCHAR"), Map.entry("character", "CHAR"),
            Map.entry("timestamp without time zone", "TIMESTAMP"), Map.entry("timestamp with time zone", "TIMESTAMPTZ"),
            Map.entry("time without time zone", "TIME"), Map.entry("time with time zone", "TIMETZ"),
            Map.entry("double precision", "DOUBLE PRECISION"), Map.entry("bit varying", "VARBIT"));
    private static final Pattern TYPE = Pattern.compile("^(.*?)(?:\\((\\d+)(?:,(\\d+))?\\))?(\\[\\])?$");

    @Override
    public List<Model.TableInfo> tables(Connection conn, String schema) throws SQLException {
        List<Model.TableInfo> out = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement("""
                SELECT c.relname, obj_description(c.oid, 'pg_class'),
                       CASE WHEN c.reltuples < 0 THEN NULL ELSE c.reltuples::bigint END,
                       ROUND(pg_total_relation_size(c.oid) / 1024.0 / 1024.0, 2)
                  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                 WHERE n.nspname = ? AND c.relkind IN ('r', 'p') AND NOT c.relispartition
                 ORDER BY c.relname""")) {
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
                SELECT c.relname, a.attnum, a.attname, format_type(a.atttypid, a.atttypmod), NOT a.attnotnull,
                       pg_get_expr(d.adbin, d.adrelid), col_description(c.oid, a.attnum), a.attidentity,
                       (SELECT array_position(i.indkey::int2[], a.attnum) - array_lower(i.indkey::int2[], 1) + 1 FROM pg_index i
                         WHERE i.indrelid = c.oid AND i.indisprimary)
                  FROM pg_attribute a
                  JOIN pg_class c ON c.oid = a.attrelid
                  JOIN pg_namespace n ON n.oid = c.relnamespace
                  LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
                 WHERE n.nspname = ? AND c.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped
                 ORDER BY c.relname, a.attnum""")) {
            ps.setString(1, schema);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    String tn = rs.getString(1);
                    if (!tables.containsKey(tn)) continue;
                    String[] t = splitType(rs.getString(4));
                    String def = Optional.ofNullable(rs.getString(6)).orElse("");
                    String ident = rs.getString(8);
                    boolean auto = (ident != null && !ident.isBlank()) || def.startsWith("nextval(");
                    if (def.startsWith("nextval(")) def = "";
                    def = def.replaceAll("::[a-z ]+(\\[\\])?$", "");
                    int pkPos = rs.getInt(9);
                    boolean pk = !rs.wasNull() && pkPos > 0;
                    cols.computeIfAbsent(tn, k -> new ArrayList<>()).add(new Model.ColumnInfo(
                            rs.getInt(2), rs.getString(3), rs.getString(7), t[0], t[1], t[2],
                            rs.getBoolean(5), pk, pk ? pkPos : 0, def, auto, auto ? "identity" : ""));
                }
            }
        }
        List<Model.TableDetail> out = new ArrayList<>();
        for (Model.TableInfo t : tables.values()) out.add(new Model.TableDetail(t, cols.getOrDefault(t.name(), List.of())));
        return out;
    }

    /** "character varying(50)" → VARCHAR / 50, "numeric(12,2)" → NUMERIC / 12 / 2 */
    static String[] splitType(String formatted) {
        String f = formatted == null ? "" : formatted.trim();
        // timestamp(6) without time zone 처럼 괄호가 중간에 오는 경우
        Matcher mid = Pattern.compile("^(timestamp|time)\\((\\d+)\\) (with|without) time zone$").matcher(f);
        if (mid.matches()) {
            String base = NAMES.get(mid.group(1) + " " + mid.group(3) + " time zone");
            return new String[]{base + "(" + mid.group(2) + ")", "", ""};
        }
        Matcher m = TYPE.matcher(f);
        if (!m.matches()) return new String[]{f.toUpperCase(Locale.ROOT), "", ""};
        String base = m.group(1).trim();
        base = NAMES.getOrDefault(base, base.toUpperCase(Locale.ROOT));
        if (m.group(4) != null) base += "[]";
        return new String[]{base, m.group(2) == null ? "" : m.group(2), m.group(3) == null || m.group(3).equals("0") ? "" : m.group(3)};
    }
}
