# DB Migration Kit

Tibero · Oracle · MariaDB · PostgreSQL · SQL Server 사이에서 **테이블 구조와 데이터를 옮기고, SQL을 변환**하는 도구예요.
폐쇄망(인터넷 없는 현장)에서도 exe 하나로 동작해요.

| | 바로 쓰기 |
|---|---|
| 🔄 **SQL 변환기** (웹) | **https://skh9301.github.io/db-migration-kit/** |
| 📖 **사용 설명서** | **https://skh9301.github.io/db-migration-kit/manual.html** (PDF 다운로드 포함) |
| 📑 **산출물 정의서** (웹·프로그램) | **https://skh9301.github.io/db-migration-kit/documents.html** |
| 🗄️ **DB 마이그레이션 도구** (Windows 프로그램) | **[Releases에서 DbSchemaTool-offline.zip 받기](https://github.com/skh9301/db-migration-kit/releases/latest)** |

## 무엇을 하나요
**DB 옮기기** (프로그램)
1. 원본 DB 접속 → 테이블 목록·건수·컬럼 조회 (조회는 읽기 전용)
2. **테이블 정의서 엑셀** 자동 생성 (테이블마다 시트 하나)
3. **대상 DB로 옮기기**: 대상 DB 문법으로 DDL 변환 → 미리보기·수정 → 테이블 생성 → 데이터 복사 → 건수 비교

**산출물 정의서** (웹 / 프로그램)
- 정의서 12종 양식(예시 포함)을 받고, 스키마를 가져오면 양식에 맞게 채워서 받아요
- 테이블 목록 · 테이블 정의서 · 인덱스 · 제약조건(관계) · 시퀀스 · 뷰 · 프로시저·함수·트리거(목록+소스) · 공통코드 · ERD(SVG 그림+관계 목록) · 용어사전·도메인(초안) · 데이터 이행 매핑 · 데이터 이행 검증 결과서
- 스키마 가져오기: **엑셀 테이블정의서 첨부**(웹에서도 됨) 또는 **DB 직접 접속**(프로그램)
- 표지·개정이력 시트, 시스템명·작성자·버전 자동 기입

**SQL 변환기** (웹 / 프로그램 안 탭)
- 쿼리, DDL, MyBatis XML을 다른 DB 문법으로 변환 (NVL, DECODE, ROWNUM, 날짜 함수, 시퀀스, `||` 연결 …)
- 엑셀 테이블 정의서 → CREATE TABLE
- 자동으로 못 바꾸는 부분(`(+)` 조인, CONNECT BY, MERGE, 프로시저)은 TODO로 표시

## 프로그램 쓰는 법
1. [Releases](https://github.com/skh9301/db-migration-kit/releases/latest)에서 `DbSchemaTool-offline.zip` 받기
2. 압축 풀고 `DbSchemaTool.exe` 더블클릭 → 브라우저가 자동으로 열려요 (http://localhost:18080)
3. 검은 창을 닫으면 종료돼요

Java 설치, 인터넷, 관리자 권한 모두 필요 없어요. 이 PC(127.0.0.1)에서만 열려요.
Tibero는 JDBC 드라이버 jar를 exe 옆 `drivers` 폴더에 넣으세요 (라이선스상 같이 배포하지 않아요).

| DB | 기본 포트 | Database 칸 |
|---|---|---|
| MariaDB / MySQL | 3306 | DB 이름 |
| Oracle | 1521 | 서비스명 |
| Tibero | 8629 | DB 이름(SID) |
| PostgreSQL | 5432 | DB 이름 (스키마 비우면 public) |
| SQL Server | 1433 | DB 이름 (스키마 비우면 dbo, SQL 인증) |

## 테스트 환경
Tibero는 무료 Docker 이미지가 없어서 같은 계열인 Oracle Database Free로 테스트해요.
`test-db\run-oracle-test.bat` (Docker Desktop 필요) → `localhost:1521 / FREEPDB1 / mig / mig`

## 직접 빌드
- 필요: JDK 17+ (jpackage 포함), Maven
- `build-package.bat` 더블클릭 → `dist\DbSchemaTool\DbSchemaTool.exe`, `dist\DbSchemaTool-offline.zip`
- 자기 PC의 JDK·Maven 경로는 `build-config.bat`에 적어요
- 개발 실행: IntelliJ에서 `DbSchemaToolApplication` ▶

### 자동 배포 (GitHub Actions)
- `v0.1.0` 같은 태그를 push → Windows에서 exe zip을 만들어 Releases에 올려요 (`.github/workflows/release.yml`)
- `main`에 화면 파일이 바뀌면 → 변환기를 GitHub Pages에 올려요 (`.github/workflows/pages.yml`)

## 구조
```
DbSchemaToolApplication   실행 진입점 (빈 포트 선택, 브라우저 자동 열기)
ApiController             /api/connect, tables, columns, definition, execute, copy
DriverLoader              JDBC 연결 (drivers 폴더 jar 실행 중 등록)
SchemaReader              DB별 메타데이터 (MariaDbReader: information_schema / OracleReader: ALL_* 뷰)
DefinitionExcelWriter     정의서 엑셀 (Apache POI)
MigrationService          대상 DB에 DDL 실행, 데이터 복사
ModelService              산출물 정의서용 스키마 전체(인덱스·제약조건·시퀀스·뷰·프로그램) 조회
static/index.html         DB 옮기기 화면
static/documents.html     산출물 정의서 화면 (docs.js: 양식·엑셀·ERD, documents.js: 화면)
static/converter.html     SQL 변환기 화면
static/engine.js          변환 엔진 (두 화면 공용)
```

## 아직 안 되는 것
- 인덱스·FK·시퀀스·뷰 자동 생성 (PK까지만 만들어요)
- 함수·프로시저·트리거 변환 (위치만 표시)
- 큰 테이블 복사 진행률 표시

## 사용한 라이브러리
Spring Boot (Apache-2.0), MariaDB Connector/J (LGPL-2.1), Oracle JDBC ojdbc11 (Oracle Free Use Terms), PostgreSQL JDBC (BSD-2), Microsoft JDBC Driver for SQL Server (MIT), Apache POI (Apache-2.0), SheetJS (Apache-2.0), xlsx-js-style (Apache-2.0)

## 라이선스
MIT · 규칙 기반 변환이라 결과는 반드시 대상 DB에서 확인하세요. 운영 DB에 바로 실행하지 마세요.
