package com.pange.dbtool;

import java.util.Locale;

/** 지원하는 DB 종류. 기본 포트와 JDBC URL 규칙을 함께 들고 있어요. */
public enum DbType {
    MARIADB("MariaDB / MySQL", 3306, "org.mariadb.jdbc.Driver"),
    ORACLE("Oracle", 1521, "oracle.jdbc.OracleDriver"),
    TIBERO("Tibero", 8629, "com.tmax.tibero.jdbc.TbDriver"),
    POSTGRES("PostgreSQL", 5432, "org.postgresql.Driver"),
    MSSQL("SQL Server", 1433, "com.microsoft.sqlserver.jdbc.SQLServerDriver");

    public final String label;
    public final int defaultPort;
    public final String driverClass;

    DbType(String label, int defaultPort, String driverClass) {
        this.label = label;
        this.defaultPort = defaultPort;
        this.driverClass = driverClass;
    }

    public String url(String host, int port, String database) {
        return switch (this) {
            case MARIADB -> "jdbc:mariadb://" + host + ":" + port + "/" + database;
            // database 칸에 서비스명을 넣으면 /서비스명, SID면 :SID 형식으로 바꿔 쓰세요
            case ORACLE -> "jdbc:oracle:thin:@//" + host + ":" + port + "/" + database;
            case TIBERO -> "jdbc:tibero:thin:@" + host + ":" + port + ":" + database;
            case POSTGRES -> "jdbc:postgresql://" + host + ":" + port + "/" + database;
            // 폐쇄망 내부 서버는 인증서가 없는 경우가 많아서 암호화 검증을 끄고 붙어요
            case MSSQL -> "jdbc:sqlserver://" + host + ":" + port + ";databaseName=" + database
                    + ";encrypt=false;trustServerCertificate=true";
        };
    }

    /** 식별자를 따옴표로 감싸기 (예약어·대소문자 보존용) */
    public String quote(String name) {
        return switch (this) {
            case MARIADB -> "`" + name.replace("`", "``") + "`";
            case MSSQL -> "[" + name.replace("]", "]]") + "]";
            default -> "\"" + name.replace("\"", "\"\"") + "\"";
        };
    }

    /** 원본 DB의 타입 이름을 해석할 기준 (변환기 '출발 DB'와 같은 의미) */
    public boolean oracleFamily() {
        return this == ORACLE || this == TIBERO;
    }

    /** 딕셔너리에 저장된 스키마 이름 모양 (Oracle 계열은 대문자) */
    public String normSchema(String schema) {
        return oracleFamily() ? schema.toUpperCase(Locale.ROOT) : schema;
    }

    /** JDBC 메타데이터 조회 때 catalog 자리 (MariaDB는 database가 곧 스키마) */
    public String metaCatalog(String schema) {
        return this == MARIADB ? schema : null;
    }

    public String metaSchema(String schema) {
        return this == MARIADB ? null : normSchema(schema);
    }
}
