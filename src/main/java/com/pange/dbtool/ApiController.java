package com.pange.dbtool;

import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.DatabaseMetaData;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.*;

/**
 * 화면(static/index.html)이 부르는 API.
 * 모든 요청이 접속 정보를 함께 보내고, 서버는 비밀번호를 어디에도 저장하지 않아요.
 */
@RestController
@RequestMapping("/api")
public class ApiController {

    private final DriverLoader drivers;
    private final MigrationService migration;
    private final ModelService models;

    public ApiController(DriverLoader drivers, MigrationService migration, ModelService models) {
        this.drivers = drivers;
        this.migration = migration;
        this.models = models;
    }

    /** 산출물 정의서 탭: 스키마 전체(테이블·인덱스·제약조건·시퀀스·뷰·프로그램)를 한 번에 */
    @PostMapping("/model")
    public ModelService.DbModel model(@RequestBody ConnInfo c) throws SQLException {
        return models.read(c);
    }

    public record CodeReq(ConnInfo conn, String table, Map<String, String> columns, Integer limit) {}

    /** 산출물 정의서 탭: 공통코드 테이블 내용 */
    @PostMapping("/codes")
    public List<Map<String, Object>> codes(@RequestBody CodeReq req) throws SQLException {
        return models.codes(req.conn(), req.table(), req.columns(), req.limit() == null ? 20000 : req.limit());
    }

    /** 1. 접속 테스트 + DB 종류·버전 알아내기 */
    @PostMapping("/connect")
    public Model.DbProduct connect(@RequestBody ConnInfo c) throws SQLException {
        try (Connection conn = drivers.connect(c)) {
            return product(conn, c);
        }
    }

    /** 2. 테이블 목록 */
    @PostMapping("/tables")
    public Map<String, Object> tables(@RequestBody ConnInfo c) throws SQLException {
        try (Connection conn = drivers.connect(c)) {
            return Map.of("db", product(conn, c),
                    "tables", SchemaReader.of(c.type()).tables(conn, c.schemaOrDefault()));
        }
    }

    public record TableReq(ConnInfo conn, List<String> tables) {}

    /** 3. 선택한 테이블의 컬럼 상세 (미리보기) */
    @PostMapping("/columns")
    public List<Model.TableDetail> columns(@RequestBody TableReq req) throws SQLException {
        try (Connection conn = drivers.connect(req.conn())) {
            return SchemaReader.of(req.conn().type()).details(conn, req.conn().schemaOrDefault(), req.tables());
        }
    }

    /** 4. 테이블 정의서 엑셀 */
    @PostMapping("/definition")
    public ResponseEntity<byte[]> definition(@RequestBody TableReq req) throws Exception {
        ConnInfo c = req.conn();
        try (Connection conn = drivers.connect(c)) {
            Model.DbProduct db = product(conn, c);
            List<Model.TableDetail> details = SchemaReader.of(c.type()).details(conn, c.schemaOrDefault(), req.tables());
            byte[] xlsx = new DefinitionExcelWriter().write(db, details);
            String fn = "테이블정의서_" + c.schemaOrDefault() + "_" + LocalDate.now() + ".xlsx";
            return ResponseEntity.ok()
                    .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(fn, StandardCharsets.UTF_8).build().toString())
                    .contentType(MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
                    .body(xlsx);
        }
    }

    public record ExecReq(ConnInfo target, List<String> statements) {}

    /** 5. 대상 DB에 DDL 실행 (화면에서 확인을 누른 뒤에만) */
    @PostMapping("/execute")
    public List<MigrationService.StmtResult> execute(@RequestBody ExecReq req) throws SQLException {
        return migration.execute(req.target(), req.statements());
    }

    public record CopyReq(ConnInfo source, ConnInfo target, List<String> tables, boolean deleteFirst, int batchSize, long maxRows) {}

    /** 6. 데이터 복사 */
    @PostMapping("/copy")
    public List<MigrationService.CopyResult> copy(@RequestBody CopyReq req) throws SQLException {
        return migration.copy(req.source(), req.target(), req.tables(), req.deleteFirst(), req.batchSize(), req.maxRows());
    }

    private Model.DbProduct product(Connection conn, ConnInfo c) throws SQLException {
        DatabaseMetaData md = conn.getMetaData();
        return new Model.DbProduct(md.getDatabaseProductName(), md.getDatabaseProductVersion(),
                md.getDriverName() + " " + md.getDriverVersion(), c.url(), c.schemaOrDefault());
    }

    /** 에러를 화면에 읽을 수 있는 문장으로 돌려줘요 */
    @ExceptionHandler(Exception.class)
    public ResponseEntity<Map<String, String>> error(Exception e) {
        String msg = Optional.ofNullable(e.getMessage()).orElse(e.getClass().getSimpleName());
        String hint = "";
        String m = msg.toLowerCase(Locale.ROOT);
        if (m.contains("access denied") || m.contains("ora-01017") || m.contains("password")) hint = "계정이나 비밀번호를 확인하세요.";
        else if (m.contains("connection refused") || m.contains("could not connect") || m.contains("socket") || m.contains("timed out") || m.contains("io exception")) hint = "DB가 켜져 있는지, IP·포트가 맞는지 확인하세요.";
        else if (m.contains("unknown database")) hint = "Database 이름을 확인하세요.";
        else if (m.contains("드라이버")) hint = "";
        return ResponseEntity.badRequest().body(Map.of("message", msg, "hint", hint));
    }
}
