@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
echo 请先关闭 Koishi 及自动重启。此工具保留原库，用停机快照建立 deadlockbot_v2 并生成配置副本。
choice /C YN /M "Koishi stopped, continue"
if not "%errorlevel%"=="1" exit /b 1
powershell.exe -NoProfile -Command ^
  "$ErrorActionPreference='Stop';" ^
  "$bots=@(Get-CimInstance Win32_Process -Filter 'Name=''node.exe''' | Where-Object { $_.CommandLine -match 'koishi|deadlockbotV1\.0|deploy-dev\.mjs' });" ^
  "if($bots.Count){Write-Host '检测到可能仍在运行的 Koishi 进程，请先检查以下 PID：' $bots.ProcessId; exit 1};" ^
  "$file=(Resolve-Path '..\koishi_dev_env\deadlockbotV1.0\data\koishi.db').Path;" ^
  "try{$lock=[IO.File]::Open($file,'Open','Read','Read')}catch{Write-Host '无法锁定 SQLite，请确认没有其他程序正在写入。';exit 1};" ^
  "try{node --no-warnings .\finish.cjs; $result=$LASTEXITCODE}finally{$lock.Dispose()};exit $result"
if errorlevel 1 echo 请保留错误信息，先不要启动机器人。
pause
