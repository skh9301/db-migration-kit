@echo off
setlocal
cd /d "%~dp0"
echo.
echo ==================================================
echo   DB 스키마 도구 - 폐쇄망용 실행 파일 만들기
echo   인터넷이 되는 PC에서 한 번만 실행하세요.
echo ==================================================
echo.

rem ---------- 0-1. 켜져 있는 DbSchemaTool 끄기 (파일이 잠겨서 빌드가 실패하지 않게) ----------
taskkill /im DbSchemaTool.exe /f >nul 2>&1

rem ---------- 0. 이 PC 설정 읽기 (build-config.bat) ----------
if exist "build-config.bat" call "build-config.bat"

rem ---------- 1. JDK(jpackage) 찾기 ----------
set "JP="
if defined CFG_JDK if exist "%CFG_JDK%\bin\jpackage.exe" set "JP=%CFG_JDK%\bin\jpackage.exe"
if defined CFG_JDK if exist "%CFG_JDK%\bin\jpackage.exe" set "JAVA_HOME=%CFG_JDK%"
if defined JAVA_HOME if exist "%JAVA_HOME%\bin\jpackage.exe" set "JP=%JAVA_HOME%\bin\jpackage.exe"
if not defined JP for /f "delims=" %%i in ('where jpackage 2^>nul') do if not defined JP set "JP=%%i"
if not defined JP for /d %%d in ("%USERPROFILE%\.jdks\*") do if exist "%%d\bin\jpackage.exe" set "JP=%%d\bin\jpackage.exe"
if not defined JP (
  echo [오류] JDK 17 이상을 못 찾았어요.
  echo        IntelliJ: File ^> Project Structure ^> SDK ^> Download JDK 로 17 이상을 받은 뒤 다시 실행하세요.
  goto :fail
)
for %%i in ("%JP%") do set "JDKBIN=%%~dpi"
if not defined JAVA_HOME for %%i in ("%JDKBIN%..") do set "JAVA_HOME=%%~fi"
echo [1/4] JDK: %JDKBIN%

rem ---------- 2. jar 만들기 (Maven) ----------
set "MVN="
if defined CFG_MVN if exist "%CFG_MVN%" set "MVN=%CFG_MVN%"
if not defined MVN if defined MAVEN_HOME if exist "%MAVEN_HOME%\bin\mvn.cmd" set "MVN=%MAVEN_HOME%\bin\mvn.cmd"
if not defined MVN for /f "delims=" %%i in ('where mvn.cmd 2^>nul') do if not defined MVN set "MVN=%%i"
rem IntelliJ 안의 Maven (2026 버전부터 폴더 이름이 maven-plugin)
for %%r in ("%ProgramFiles%\JetBrains" "%LOCALAPPDATA%\Programs" "E:\dev\tools" "D:\dev\tools" "C:\dev\tools") do (
  if not defined MVN for /d %%d in ("%%~r\*") do (
    if exist "%%d\plugins\maven-plugin\lib\maven3\bin\mvn.cmd" set "MVN=%%d\plugins\maven-plugin\lib\maven3\bin\mvn.cmd"
    if exist "%%d\plugins\maven\lib\maven3\bin\mvn.cmd" set "MVN=%%d\plugins\maven\lib\maven3\bin\mvn.cmd"
  )
)
if defined MVN echo [2/4] Maven: %MVN%

if defined MVN goto :build_jar
if exist "target\db-schema-tool.jar" (
  echo [2/4] Maven을 못 찾아서 이미 만들어진 target\db-schema-tool.jar 를 써요.
  goto :package
)
echo [오류] Maven을 못 찾았어요.
echo        build-config.bat 의 CFG_MVN 경로를 확인하거나,
echo        IntelliJ 오른쪽 Maven 탭 ^> Lifecycle ^> package 를 한 번 실행한 뒤 이 파일을 다시 실행하세요.
goto :fail

:build_jar
echo [2/4] jar 만드는 중... (처음엔 라이브러리를 받느라 몇 분 걸려요)
call "%MVN%" -q -B -DskipTests package
if errorlevel 1 (
  echo [오류] Maven 빌드가 실패했어요. 위의 메시지를 확인하세요.
  goto :fail
)

:package
rem ---------- 3. exe + Java 런타임 묶기 (jpackage) ----------
echo [3/4] exe 만드는 중... (Java 런타임을 같이 넣어서 폐쇄망 PC에 Java가 없어도 돼요)
if exist "build\input" rmdir /s /q "build\input"
mkdir "build\input"
copy /y "target\db-schema-tool.jar" "build\input\" >nul
if exist "dist\DbSchemaTool" rmdir /s /q "dist\DbSchemaTool"
"%JP%" --type app-image --name DbSchemaTool --app-version 0.1.0 --vendor Pange ^
  --input build\input --main-jar db-schema-tool.jar --dest dist ^
  --win-console --java-options "-Dfile.encoding=UTF-8"
if errorlevel 1 (
  echo [오류] jpackage가 실패했어요. 위의 메시지를 확인하세요.
  goto :fail
)
xcopy /e /i /y /q "drivers" "dist\DbSchemaTool\drivers" >nul
copy /y "사용법.txt" "dist\DbSchemaTool\" >nul
copy /y "src\main\resources\static\manual.pdf" "dist\DbSchemaTool\사용설명서.pdf" >nul

rem ---------- 4. zip으로 묶기 ----------
echo [4/4] zip 만드는 중...
if exist "dist\DbSchemaTool-offline.zip" del /q "dist\DbSchemaTool-offline.zip"
powershell -NoProfile -Command "Compress-Archive -Path 'dist\DbSchemaTool' -DestinationPath 'dist\DbSchemaTool-offline.zip'"

echo.
echo ==================================================
echo   완료!
echo   - 바로 실행:  dist\DbSchemaTool\DbSchemaTool.exe
echo   - 폐쇄망 반입: dist\DbSchemaTool-offline.zip
echo     (압축 풀고 DbSchemaTool.exe 더블클릭)
echo ==================================================
echo.
pause
exit /b 0

:fail
echo.
pause
exit /b 1
