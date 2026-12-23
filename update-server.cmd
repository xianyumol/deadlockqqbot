@echo off
setlocal
set "SOURCE_DIR=%USERPROFILE%\Desktop\deadlockbot-source"
set "KOISHI_DIR=%USERPROFILE%\Desktop\deadlocknew\koishi_dev_env\deadlockbotV1.0"
set "REPOSITORY=https://gitee.com/xianyumol/deadlockbot.git"

if not exist "%KOISHI_DIR%\koishi.yml" (
  echo Existing Koishi config was not found:
  echo "%KOISHI_DIR%\koishi.yml"
  goto failed
)
where.exe git.exe >nul 2>nul || (
  echo Install Git for Windows on this server first.
  goto failed
)
where.exe npm.cmd >nul 2>nul || (
  echo npm was not found on this server.
  goto failed
)

echo Koishi directory: "%KOISHI_DIR%"
echo Close the old bot window before continuing.
pause

if exist "%SOURCE_DIR%\.git" (
  git -C "%SOURCE_DIR%" pull --ff-only || goto failed
) else (
  git clone "%REPOSITORY%" "%SOURCE_DIR%" || goto failed
)

pushd "%SOURCE_DIR%" || goto failed
set "LOCK_HASH="
for /f %%H in ('git hash-object package-lock.json') do set "LOCK_HASH=%%H"
if not defined LOCK_HASH goto failed
set "INSTALLED_LOCK_HASH="
if exist "node_modules\.deadlock-lock" set /p INSTALLED_LOCK_HASH=<"node_modules\.deadlock-lock"
if not "%INSTALLED_LOCK_HASH%"=="%LOCK_HASH%" (
  call npm.cmd ci || goto failed
  >"node_modules\.deadlock-lock" echo %LOCK_HASH%
)

call npm.cmd run deploy:dev:start -- --preserve-config --koishi-dir "%KOISHI_DIR%"
if errorlevel 1 goto failed
popd
exit /b 0

:failed
echo Update stopped. See the message above.
pause
exit /b 1
