@echo off
setlocal
node "%~dp0scripts\push-to-gitee.mjs"
set "RESULT=%ERRORLEVEL%"
pause
exit /b %RESULT%
