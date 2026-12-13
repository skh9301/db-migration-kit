@echo off
set "PATH=%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin;%ProgramFiles%\Docker\Docker\resources\bin;%PATH%"
docker stop mig-oracle
echo 테스트용 Oracle을 껐어요. 데이터는 남아 있어서 run-oracle-test.bat 으로 다시 켜면 그대로예요.
echo 완전히 지우려면:  docker rm -f mig-oracle  그리고  docker volume rm mig-oracle-data
pause
