package com.pange.dbtool;

import java.util.List;

/** 조회 결과를 담는 단순한 레코드들 */
public final class Model {
    private Model() {}

    public record DbProduct(String product, String version, String driver, String url, String schema) {}

    public record TableInfo(String name, String comment, Long rows, Double sizeMb, String engine) {}

    /**
     * 정의서 한 줄. dataType/length/scale 은 정의서에 쓰는 모양 그대로예요.
     * (예: VARCHAR / 100, DECIMAL / 15 / 2, DATETIME(6))
     */
    public record ColumnInfo(int no, String name, String comment, String dataType, String length, String scale,
                             boolean nullable, boolean pk, int pkSeq, String defaultValue, boolean autoIncrement,
                             String extra) {}

    public record TableDetail(TableInfo table, List<ColumnInfo> columns) {}
}
