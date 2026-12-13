package com.pange.dbtool;

/**
 * 화면에서 받는 접속 정보. 비밀번호는 저장하지 않고 요청마다 받아서 쓰고 버려요.
 * schema가 비어 있으면 MariaDB는 database, Oracle/Tibero는 접속 계정, PostgreSQL은 public, SQL Server는 dbo를 써요.
 */
public record ConnInfo(DbType type, String host, Integer port, String database,
                       String schema, String user, String password) {

    public int portOrDefault() {
        return port != null && port > 0 ? port : type.defaultPort;
    }

    public String schemaOrDefault() {
        if (schema != null && !schema.isBlank()) return schema.trim();
        return switch (type) {
            case MARIADB -> database;
            case POSTGRES -> "public";
            case MSSQL -> "dbo";
            default -> user.toUpperCase();
        };
    }

    public String url() {
        return type.url(host == null || host.isBlank() ? "localhost" : host.trim(), portOrDefault(), database.trim());
    }
}
