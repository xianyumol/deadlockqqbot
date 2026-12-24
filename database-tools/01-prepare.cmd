@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
set "PSQL=C:\Program Files\PostgreSQL\19\bin\psql.exe"
if not exist "%PSQL%" goto fail
echo 只在工具目录安装迁移依赖，保留 Koishi 原有依赖。
call npm.cmd ci --ignore-scripts --no-audit --no-fund
if errorlevel 1 goto fail
echo 第一次输入 postgres 管理员密码，然后输入两次新的 deadlockbot 专用密码。输入时不显示字符。
echo 如果已存在同名库或账号，脚本会停止，不会覆盖。
"%PSQL%" -X -W -h 127.0.0.1 -p 5432 -U postgres -d postgres -f prepare.sql
if errorlevel 1 goto fail
echo 最后再输入一次新密码，验证专用账号。
"%PSQL%" -X -W -h 127.0.0.1 -p 5432 -U deadlockbot -d deadlockbot -c "SELECT current_database(), current_user;"
if errorlevel 1 goto fail
echo 专用数据库已就绪。下一步运行 02-rehearse.cmd。
pause
exit /b 0
:fail
echo 准备未完成。请保留报错信息，不要删除任何已有数据库或账号。
pause
exit /b 1
