@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
node --no-warnings migrate.cjs rehearse
if errorlevel 1 goto fail
pause
exit /b 0
:fail
echo 演练未通过，请勿切换数据库。
pause
exit /b 1
