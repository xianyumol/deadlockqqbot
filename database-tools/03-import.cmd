@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
echo 正式导入前请先通过演练，停止 Koishi，并关闭自动重启。导入后不要再启动旧配置。
choice /C YN /M "Koishi stopped and ready to import"
if errorlevel 2 exit /b 1
if not "%errorlevel%"=="1" exit /b 1
node --no-warnings migrate.cjs import
if errorlevel 1 goto fail
pause
exit /b 0
:fail
echo 导入未确认成功，保留备份和原配置，请先检查错误。
pause
exit /b 1
