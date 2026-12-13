@echo off
cd /d "%~dp0"
rem 개발 PC용: 만들어 둔 exe나 jar를 실행해요
if exist "dist\DbSchemaTool\DbSchemaTool.exe" (
  start "" "dist\DbSchemaTool\DbSchemaTool.exe"
  exit /b 0
)
if exist "target\db-schema-tool.jar" (
  java -jar "target\db-schema-tool.jar"
  pause
  exit /b 0
)
echo 아직 실행 파일이 없어요. build-package.bat 을 먼저 실행하세요.
pause
