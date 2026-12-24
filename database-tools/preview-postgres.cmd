@echo off
setlocal
chcp 65001 >nul
echo 本步骤只读核对数据并在备份目录生成配置副本，不覆盖原配置。
node --no-warnings "%~dp0preview-postgres.cjs"
pause
