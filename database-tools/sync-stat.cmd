@echo off
setlocal
chcp 65001 >nul
echo 请保持 Koishi 停止。只在按 Y 确认后同步一条消息计数，随后生成配置副本，不覆盖原配置。
node --no-warnings "%~dp0preview-postgres.cjs" --sync-stat
pause
