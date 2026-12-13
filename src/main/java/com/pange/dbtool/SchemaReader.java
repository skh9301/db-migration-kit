package com.pange.dbtool;

import java.sql.Connection;
import java.sql.SQLException;
import java.util.List;

/** DB 종류별로 메타데이터(딕셔너리)를 읽는 방법 */
public interface SchemaReader {
    List<Model.TableInfo> tables(Connection conn, String schema) throws SQLException;

    /** tables가 비어 있으면 전체 테이블 */
    List<Model.TableDetail> details(Connection conn, String schema, List<String> tables) throws SQLException;

    static SchemaReader of(DbType type) {
        return switch (type) {
            case ORACLE, TIBERO -> new OracleReader();
            case POSTGRES -> new PostgresReader();
            case MSSQL -> new MssqlReader();
            default -> new MariaDbReader();
        };
    }
}
