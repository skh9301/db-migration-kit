package com.pange.dbtool;

/** 지원하는 DB 종류. 기본 포트와 JDBC URL 규칙을 함께 들고 있어요. */
public enum DbType {
    MARIADB("MariaDB / MySQL", 3306, "org.mariadb.jdbc.Driver"),
    ORACLE("Oracle", 1521, "oracle.jdbc.OracleDriver"),
    TIBERO("Tibero", 8629, "com.tmax.tibero.jdbc.TbDriver");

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
        };
    }

    /** 식별자를 따옴표로 감싸기 (예약어·대소문자 보존용) */
    public String quote(String name) {
        return this == MARIADB ? "`" + name.replace("`", "``") + "`" : "\"" + name.replace("\"", "\"\"") + "\"";
    }

    /** 원본 DB의 타입 이름을 해석할 기준 (변환기 '출발 DB'와 같은 의미) */
    public boolean oracleFamily() {
        return this == ORACLE || this == TIBERO;
    }
}
