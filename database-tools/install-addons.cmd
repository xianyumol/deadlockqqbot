@echo off
setlocal
chcp 65001 >nul
echo 请确认 Koishi 已停止。本次仅安装两个插件，不会切换数据库。
node "%~dp0install-addons.cjs"
if errorlevel 1 goto failed
pause
exit /b 0
:failed
echo 请保留错误信息，暂时不要启动机器人。
pause
exit /b 1
