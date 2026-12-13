@echo off
title 테스트용 Oracle (Docker)
set "PATH=%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin;%ProgramFiles%\Docker\Docker\resources\bin;%PATH%"

docker info >nul 2>&1
if not errorlevel 1 goto dockerok
echo [..] Docker Desktop 켜는 중...
if exist "%LOCALAPPDATA%\Programs\DockerDesktop\Docker Desktop.exe" start "" "%LOCALAPPDATA%\Programs\DockerDesktop\Docker Desktop.exe"
if exist "%ProgramFiles%\Docker\Docker\Docker Desktop.exe" start "" "%ProgramFiles%\Docker\Docker\Docker Desktop.exe"
:waitdocker
timeout /t 5 /nobreak >nul
docker info >nul 2>&1
if errorlevel 1 goto waitdocker
:dockerok
echo [OK] Docker 실행 중

docker container inspect mig-oracle >nul 2>&1
if not errorlevel 1 goto startold
echo [..] 테스트용 Oracle 컨테이너를 만들어요. 처음에는 이미지(약 1~2GB)를 받느라 몇 분 걸려요.
docker run -d --name mig-oracle -p 1521:1521 -e ORACLE_PASSWORD=oracle -e APP_USER=mig -e APP_USER_PASSWORD=mig -v mig-oracle-data:/opt/oracle/oradata gvenzl/oracle-free:slim-faststart
if errorlevel 1 goto fail
goto waitdb
:startold
docker start mig-oracle >nul
if errorlevel 1 goto fail

:waitdb
echo [..] DB가 준비될 때까지 기다리는 중... (보통 1분 안쪽)
set /a TRIES=0
:waitloop
timeout /t 5 /nobreak >nul
docker logs mig-oracle 2>&1 | findstr /c:"DATABASE IS READY TO USE" >nul
if not errorlevel 1 goto ready
set /a TRIES+=1
if %TRIES% GEQ 72 goto slow
goto waitloop

:ready
echo.
echo ==================================================
echo   테스트용 Oracle 준비 완료 (Oracle Database 23ai Free)
echo   호스트   : localhost
echo   포트     : 1521
echo   서비스명 : FREEPDB1
echo   계정     : mig  /  비밀번호 : mig
echo   (관리자 계정 system / oracle)
echo.
echo   DB 스키마 도구의 [대상 DB로 옮기기]에서
echo   [테스트용 Oracle 값 채우기] 를 누르면 위 값이 들어가요.
echo   끌 때는 stop-oracle-test.bat
echo ==================================================
goto end

:slow
echo [!] 6분이 지나도 준비 완료 메시지가 없어요. 아래 로그를 확인하세요.
docker logs --tail 30 mig-oracle
goto end

:fail
echo [오류] 컨테이너를 만들거나 켜지 못했어요. 1521 포트를 다른 프로그램이 쓰고 있는지 확인하세요.

:end
echo.
pause
