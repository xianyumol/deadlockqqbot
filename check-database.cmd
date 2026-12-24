@echo off
setlocal
chcp 65001 >nul
set "CHECK_ROOT=%~dp0"
if not defined KOISHI_DEV_DIR set "KOISHI_DEV_DIR=%CHECK_ROOT%koishi_dev_env\deadlockbotV1.0"
if not exist "%KOISHI_DEV_DIR%\koishi.yml" if exist "%USERPROFILE%\Desktop\deadlocknew\koishi_dev_env\deadlockbotV1.0\koishi.yml" set "KOISHI_DEV_DIR=%USERPROFILE%\Desktop\deadlocknew\koishi_dev_env\deadlockbotV1.0"
echo === 1. Koishi / SQLite ===
node --no-warnings -e "const fs=require('fs'),p=require('path'),dir=process.env.KOISHI_DEV_DIR;console.log('Node',process.version);if(!fs.existsSync(p.join(dir,'koishi.yml'))){console.log('找不到 koishi.yml，请放在 deadlocknew 目录运行。');process.exit(1)};const y=fs.readFileSync(p.join(dir,'koishi.yml'),'utf8');if(!/^\s*database-sqlite(?::[^\s:]+)?:\s*[\r\n]+\s+path:\s*['\x22]?data[\\/]koishi\.db['\x22]?\s*$/m.test(y)){console.log('SQLite 配置与默认路径不一致，跳过读取。');process.exit(1)};const file=p.join(dir,'data','koishi.db');if(!fs.existsSync(file)){console.log('koishi.db 不存在');process.exit(1)};const st=fs.statSync(file);console.log('koishi.db:',(st.size/1048576).toFixed(2),'MiB',st.mtime.toLocaleString());console.log('Koishi PostgreSQL 驱动:',fs.existsSync(p.join(dir,'node_modules','@koishijs','plugin-database-postgres','package.json'))?'已安装':'未安装');if(['-wal','-journal','-shm'].some(s=>fs.existsSync(file+s))){console.log('检测到 SQLite 辅助文件，跳过表检查。');process.exit(0)};try{const db=new (require('node:sqlite').DatabaseSync)(file,{readOnly:true});try{const names=db.prepare('SELECT name FROM sqlite_master WHERE type=? ORDER BY name').all('table').map(t=>t.name).filter(n=>!n.startsWith('sqlite_'));console.log('表数量:',names.length);console.log('表名:',names.map(n=>/^[a-zA-Z0-9_.]+$/.test(n)?n:'[other]').join(', '))}finally{db.close()}}catch(e){console.log('跳过表检查:',e.code||'SQLite unavailable')}"
echo.
echo === 2. PostgreSQL ===
powershell.exe -NoProfile -Command ^
  "$ErrorActionPreference='Stop';" ^
  "$services=@(Get-CimInstance Win32_Service | Where-Object { $_.Name -like 'postgresql*' });" ^
  "if(!$services.Count){Write-Host '未找到 PostgreSQL 服务';exit 1};" ^
  "foreach($service in $services){" ^
  "  Write-Host $service.Name $service.State;" ^
  "  if($service.PathName -notmatch '(?i)^.*?([A-Z]:\\.*?\\)pg_ctl\.exe'){Write-Host '未定位 pg_ctl.exe';continue};" ^
  "  $bin=$Matches[1]; $psql=Join-Path $bin 'psql.exe'; $ready=Join-Path $bin 'pg_isready.exe';" ^
  "  if(Test-Path -LiteralPath $psql){Write-Host 'psql:' $psql}else{Write-Host '未找到 psql.exe'};" ^
  "  if($service.State -ne 'Running'){continue};" ^
  "  $ids=@($service.ProcessId); $ids+=@(Get-CimInstance Win32_Process -Filter ('ParentProcessId='+$service.ProcessId) | Where-Object Name -eq 'postgres.exe' | Select-Object -ExpandProperty ProcessId);" ^
  "  $ports=@(Get-NetTCPConnection -State Listen | Where-Object { $ids -contains $_.OwningProcess } | Select-Object -ExpandProperty LocalPort -Unique);" ^
  "  if(!$ports.Count){Write-Host '无法确定监听端口，请检查服务权限';continue};" ^
  "  foreach($port in $ports){" ^
  "    Write-Host 'Port:' $port;" ^
  "    if(Test-Path -LiteralPath $ready){& $ready -q -h 127.0.0.1 -p $port -U postgres -d postgres -t 3; if($LASTEXITCODE -eq 0){Write-Host '127.0.0.1 接受连接（未验证登录密码）'}else{Write-Host '连接检查返回码:' $LASTEXITCODE}}" ^
  "  }" ^
  "}"
echo.
echo 检查结束。无需发送密码、配置文件或数据库文件。
if /i not "%~1"=="--no-pause" pause
endlocal
