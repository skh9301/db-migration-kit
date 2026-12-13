package com.pange.dbtool;

import org.apache.poi.ss.usermodel.*;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.ss.util.CellRangeAddressList;
import org.apache.poi.ss.util.WorkbookUtil;
import org.apache.poi.xssf.usermodel.XSSFColor;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;

/**
 * 테이블 정의서 엑셀을 만들어요.
 * 형식은 SQL 마이그레이션 변환기의 '정의서 양식'과 같아서, 이 파일을 변환기에 그대로 첨부하면 DDL이 나와요.
 *  - 시트 하나 = 테이블 하나 (시트 이름 = 테이블명)
 *  - B1: 테이블 설명, 3행: 제목 줄, 4행부터 컬럼
 */
public class DefinitionExcelWriter {

    private static final String[] HEAD = {"No", "컬럼ID", "컬럼한글명", "데이터타입", "길이", "소수", "NULL", "PK", "기본값", "자동증가", "비고"};
    private static final int[] WIDTH = {6, 24, 20, 16, 9, 7, 7, 6, 22, 9, 26};

    public byte[] write(Model.DbProduct db, List<Model.TableDetail> tables) throws IOException {
        try (XSSFWorkbook wb = new XSSFWorkbook(); ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            Styles st = new Styles(wb);
            writeIndex(wb, st, db, tables);
            writeTables(wb, st, tables, new HashSet<>(Set.of("테이블목록")));
            wb.write(bos);
            return bos.toByteArray();
        }
    }

    /** 다른 정의서와 한 파일로 묶을 때 쓰는 부분 */
    void writeIndexInto(XSSFWorkbook wb, Styles st, Model.DbProduct db, List<Model.TableDetail> tables) {
        writeIndex(wb, st, db, tables);
    }

    void writeTables(XSSFWorkbook wb, Styles st, List<Model.TableDetail> tables, Set<String> used) {
        for (Model.TableDetail t : tables) writeTable(wb, st, t, used);
    }

    private void writeIndex(Workbook wb, Styles st, Model.DbProduct db, List<Model.TableDetail> tables) {
        Sheet s = wb.createSheet("테이블목록");
        Row r0 = s.createRow(0);
        cell(r0, 0, "테이블 정의서", st.title);
        Row r1 = s.createRow(1);
        cell(r1, 0, db.product() + " " + db.version() + " · 스키마 " + db.schema() + " · 생성 "
                + LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm")), st.muted);
        String[] h = {"No", "테이블명", "테이블 설명", "컬럼 수", "건수(추정)", "크기(MB)"};
        int[] w = {6, 32, 30, 10, 14, 12};
        Row hr = s.createRow(3);
        for (int i = 0; i < h.length; i++) {
            cell(hr, i, h[i], st.head);
            s.setColumnWidth(i, w[i] * 256);
        }
        int r = 4, no = 1;
        for (Model.TableDetail t : tables) {
            Row row = s.createRow(r++);
            cell(row, 0, String.valueOf(no++), st.body);
            cell(row, 1, t.table().name(), st.body);
            cell(row, 2, nz(t.table().comment()), st.body);
            num(row, 3, t.columns().size(), st.body);
            if (t.table().rows() != null) num(row, 4, t.table().rows(), st.body); else cell(row, 4, "", st.body);
            if (t.table().sizeMb() != null) num(row, 5, t.table().sizeMb(), st.body); else cell(row, 5, "", st.body);
        }
        Row note = s.createRow(r + 1);
        cell(note, 0, "건수는 DB 통계 기준의 추정값이에요. 이 시트처럼 제목 줄(컬럼ID, 데이터타입…)이 없는 시트는 변환기가 무시해요.", st.muted);
        s.createFreezePane(0, 4);
    }

    private void writeTable(Workbook wb, Styles st, Model.TableDetail t, Set<String> used) {
        String name = t.table().name();
        String sheetName = WorkbookUtil.createSafeSheetName(name);
        if (sheetName.length() > 31) sheetName = sheetName.substring(0, 31);
        String base = sheetName;
        for (int i = 2; used.contains(sheetName.toLowerCase(Locale.ROOT)); i++) {
            String suffix = "~" + i;
            sheetName = base.substring(0, Math.min(base.length(), 31 - suffix.length())) + suffix;
        }
        used.add(sheetName.toLowerCase(Locale.ROOT));
        Sheet s = wb.createSheet(sheetName);

        Row r0 = s.createRow(0);
        cell(r0, 0, "테이블 설명", st.label);
        cell(r0, 1, nz(t.table().comment()), st.input);
        cell(r0, 2, "", st.input);
        cell(r0, 3, "", st.input);
        s.addMergedRegion(new CellRangeAddress(0, 0, 1, 3));
        if (!sheetName.equals(name)) {
            // 시트 이름이 31자 제한으로 잘린 경우 원래 이름을 남겨요
            Row r1 = s.createRow(1);
            cell(r1, 0, "원래 테이블명", st.label);
            cell(r1, 1, name, st.input);
        }
        Row hr = s.createRow(2);
        for (int i = 0; i < HEAD.length; i++) {
            cell(hr, i, HEAD[i], st.head);
            s.setColumnWidth(i, WIDTH[i] * 256);
        }
        int r = 3;
        for (Model.ColumnInfo c : t.columns()) {
            Row row = s.createRow(r++);
            cell(row, 0, String.valueOf(c.no()), st.body);
            cell(row, 1, c.name(), st.input);
            cell(row, 2, nz(c.comment()), st.input);
            cell(row, 3, c.dataType(), st.input);
            cell(row, 4, c.length(), st.input);
            cell(row, 5, c.scale(), st.input);
            cell(row, 6, c.nullable() ? "Y" : "N", st.inputCenter);
            cell(row, 7, c.pk() ? "Y" : "", st.inputCenter);
            cell(row, 8, c.defaultValue(), st.input);
            cell(row, 9, c.autoIncrement() ? "Y" : "", st.inputCenter);
            cell(row, 10, c.pk() && c.pkSeq() > 1 ? "PK " + c.pkSeq() + "번째" + extra(c.extra()) : extra(c.extra()).trim(), st.input);
        }
        if (r > 3) {
            DataValidationHelper dvh = s.getDataValidationHelper();
            DataValidation yn = dvh.createValidation(dvh.createExplicitListConstraint(new String[]{"Y", "N"}), new CellRangeAddressList(3, r + 50, 6, 6));
            s.addValidationData(yn);
            DataValidation y = dvh.createValidation(dvh.createExplicitListConstraint(new String[]{"Y"}), new CellRangeAddressList(3, r + 50, 7, 7));
            s.addValidationData(y);
        }
        s.createFreezePane(0, 3);
    }

    private static String extra(String e) {
        if (e == null || e.isBlank()) return "";
        String v = e.replaceAll("(?i)auto_increment", "").trim();
        return v.isEmpty() ? "" : " " + v;
    }

    private static String nz(String s) { return s == null ? "" : s; }

    private static void cell(Row r, int c, String v, CellStyle st) {
        Cell cell = r.createCell(c);
        cell.setCellValue(v == null ? "" : v);
        cell.setCellStyle(st);
    }

    private static void num(Row r, int c, double v, CellStyle st) {
        Cell cell = r.createCell(c);
        cell.setCellValue(v);
        cell.setCellStyle(st);
    }

    static final class Styles {
        final CellStyle title, muted, head, body, label, input, inputCenter, wrap;

        Styles(XSSFWorkbook wb) {
            Font base = font(wb, false, 10, null);
            Font bold = font(wb, true, 10, null);
            Font white = font(wb, true, 10, IndexedColors.WHITE.getIndex());
            Font big = font(wb, true, 14, null);
            Font grey = font(wb, false, 10, IndexedColors.GREY_50_PERCENT.getIndex());
            title = style(wb, big, null, false);
            muted = style(wb, grey, null, false);
            head = style(wb, white, new byte[]{(byte) 0x1F, (byte) 0x1F, (byte) 0x1F}, true);
            head.setAlignment(HorizontalAlignment.CENTER);
            body = style(wb, base, null, true);
            label = style(wb, bold, null, false);
            input = style(wb, base, new byte[]{(byte) 0xFF, (byte) 0xF2, (byte) 0xCC}, true);
            inputCenter = style(wb, base, new byte[]{(byte) 0xFF, (byte) 0xF2, (byte) 0xCC}, true);
            inputCenter.setAlignment(HorizontalAlignment.CENTER);
            wrap = style(wb, base, null, true);
            wrap.setWrapText(true);
            wrap.setVerticalAlignment(VerticalAlignment.TOP);
        }

        private static Font font(Workbook wb, boolean b, int size, Short color) {
            Font f = wb.createFont();
            f.setFontName("Arial");
            f.setBold(b);
            f.setFontHeightInPoints((short) size);
            if (color != null) f.setColor(color);
            return f;
        }

        private static CellStyle style(XSSFWorkbook wb, Font f, byte[] rgb, boolean border) {
            var s = wb.createCellStyle();
            s.setFont(f);
            if (rgb != null) {
                s.setFillForegroundColor(new XSSFColor(rgb, null));
                s.setFillPattern(FillPatternType.SOLID_FOREGROUND);
            }
            if (border) {
                s.setBorderTop(BorderStyle.THIN);
                s.setBorderBottom(BorderStyle.THIN);
                s.setBorderLeft(BorderStyle.THIN);
                s.setBorderRight(BorderStyle.THIN);
                short g = IndexedColors.GREY_40_PERCENT.getIndex();
                s.setTopBorderColor(g);
                s.setBottomBorderColor(g);
                s.setLeftBorderColor(g);
                s.setRightBorderColor(g);
            }
            s.setVerticalAlignment(VerticalAlignment.CENTER);
            return s;
        }
    }
}
