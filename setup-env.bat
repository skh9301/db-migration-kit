@echo off
setlocal
cd /d "%~dp0"
if exist "build-config.bat" call "build-config.bat"
echo.
echo ==================================================
echo   Java / Maven 환경변수 설정 (현재 사용자만, 관리자 권한 필요 없음)
echo   JAVA_HOME  = %CFG_JDK%
echo   MAVEN_HOME = Maven 폴더 (IntelliJ 안의 Maven)
echo   Path 에 두 곳의 bin 을 추가해요. 이미 있으면 건너뛰어요.
echo ==================================================
echo.
if not exist "%CFG_JDK%\bin\java.exe" (
  echo [오류] JDK를 못 찾았어요: %CFG_JDK%
  echo        build-config.bat 의 CFG_JDK 를 고쳐주세요.
  goto :end
)
if not exist "%CFG_MVN%" (
  echo [오류] Maven을 못 찾았어요: %CFG_MVN%
  echo        build-config.bat 의 CFG_MVN 을 고쳐주세요.
  goto :end
)
for %%i in ("%CFG_MVN%") do set "MVNBIN=%%~dpi"
for %%i in ("%MVNBIN%..") do set "MVNHOME=%%~fi"
set /p OK=계속할까요? (Y/N) 
if /i not "%OK%"=="Y" goto :end
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$jdk='%CFG_JDK%'; $mvn='%MVNHOME%';" ^
  "[Environment]::SetEnvironmentVariable('JAVA_HOME',$jdk,'User');" ^
  "[Environment]::SetEnvironmentVariable('MAVEN_HOME',$mvn,'User');" ^
  "$p=[Environment]::GetEnvironmentVariable('Path','User'); if(-not $p){$p=''};" ^
  "$items=$p.Split(';')|Where-Object{$_ -ne ''};" ^
  "foreach($b in @(\"$jdk\bin\",\"$mvn\bin\")){ if(-not ($items -contains $b)){ $items += $b; Write-Host ('  Path 추가: '+$b) } else { Write-Host ('  이미 있음: '+$b) } };" ^
  "[Environment]::SetEnvironmentVariable('Path',($items -join ';'),'User');" ^
  "Write-Host '  JAVA_HOME, MAVEN_HOME 설정 완료'"
echo.
echo 완료! 새로 여는 cmd 창부터 적용돼요. (열려 있는 IntelliJ는 재시작)
echo 확인: 새 cmd 창에서  java -version  /  mvn -v
:end
echo.
pause
