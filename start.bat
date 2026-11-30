@echo off
chcp 65001 >nul
setlocal

set "ROOT=%~dp0"
if exist "%ROOT%docker-compose.yml" (
  set "REPO=%ROOT%"
) else (
  set "REPO=%ROOT%eidolon-sc\"
)

cd /d "%REPO%"

echo ==================================================
echo   Eidolon-SC / SC Line : 正在启动
echo ==================================================
echo.

docker info >nul 2>&1
if errorlevel 1 (
  echo [错误] 未检测到正在运行的 Docker 引擎。
  echo        请先打开 Docker Desktop，等左下角显示 "Engine running" 后再双击启动。
  echo.
  pause
  exit /b 1
)

if exist "%REPO%deploy\preflight-check.ps1" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%REPO%deploy\preflight-check.ps1"
) else if exist "%REPO%deploy\detect-host-ips.ps1" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%REPO%deploy\detect-host-ips.ps1" >nul 2>&1
)

docker compose up -d
if errorlevel 1 (
  echo.
  echo [错误] 启动失败，请检查容器日志（docker compose logs）。
  pause
  exit /b 1
)

echo.
echo 正在等待网页服务就绪...
powershell -NoProfile -Command "$deadline=(Get-Date).AddSeconds(15); while((Get-Date) -lt $deadline){ try{ $r=Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 http://localhost:3000; if($r.StatusCode -ge 200){ break } }catch{}; Start-Sleep -Milliseconds 800 }" >nul 2>&1

echo.
echo ==================================================
echo   电脑端入口: http://localhost:3000
echo   手机伴侣:   点击网页左下角「手机伴侣」扫码下载与配对
echo ==================================================
start "" http://localhost:3000

echo.
echo 停止服务: 运行 docker compose down
pause
