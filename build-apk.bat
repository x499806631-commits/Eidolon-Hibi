@echo off
chcp 65001 >nul
setlocal

set "ROOT=%~dp0"
set "MOBILE=%ROOT%mobile-app"
set "KEYSTORE_DIR=%MOBILE%\android\keystore"
set "KEYSTORE_FILE=%KEYSTORE_DIR%\companion-release.jks"
set "RELEASE_DIR=%MOBILE%\release"

if exist "%ROOT%frontend\public\sounds" (
    set "WEB_PUBLIC=%ROOT%frontend\public"
) else (
    set "WEB_PUBLIC=%ROOT%eidolon-sc\frontend\public"
)

echo ==================================================
echo   SC Line · 安卓伴侣 APP 一键打包 (Docker)
echo ==================================================
echo.

docker info >nul 2>&1
if errorlevel 1 (
    echo [错误] 未检测到正在运行的 Docker，请先打开 Docker Desktop 后重试。
    pause
    exit /b 1
)

echo [1/3] 同步音效与 Spine 3.6 立绘运行库...
if exist "%WEB_PUBLIC%\sounds" (
    if not exist "%MOBILE%\public\sounds" mkdir "%MOBILE%\public\sounds"
    xcopy /E /I /Y /Q "%WEB_PUBLIC%\sounds\*" "%MOBILE%\public\sounds\" >nul
)
if exist "%WEB_PUBLIC%\vendor\spine-3.6" (
    if not exist "%MOBILE%\public\vendor\spine-3.6" mkdir "%MOBILE%\public\vendor\spine-3.6"
    xcopy /E /I /Y /Q "%WEB_PUBLIC%\vendor\spine-3.6\*" "%MOBILE%\public\vendor\spine-3.6\" >nul
)

echo [2/3] 检查固定签名证书（确保后续升级可直接覆盖安装）...
if not exist "%KEYSTORE_DIR%" mkdir "%KEYSTORE_DIR%"
if not exist "%KEYSTORE_FILE%" (
    echo       首次打包：正在生成固定签名证书 companion-release.jks ...
    docker run --rm -v "%KEYSTORE_DIR%:/keystore" eclipse-temurin:21-jdk-noble keytool -genkeypair -v ^
        -keystore /keystore/companion-release.jks ^
        -storepass eidolon283companion ^
        -keypass eidolon283companion ^
        -alias eidolon283 ^
        -keyalg RSA -keysize 2048 -validity 10000 ^
        -dname "CN=283 Companion, OU=EidolonSC, O=283Pro, L=Tokyo, ST=Tokyo, C=JP"
    if errorlevel 1 (
        echo [错误] 生成签名证书失败，请检查网络连接后重试。
        pause
        exit /b 1
    )
) else (
    echo       已找到本地固定签名证书，将复用同一签名。
)

echo [3/3] 正在通过 Docker 编译并签名 eidolon-companion.apk（首次需下载 Android SDK，耗时约 3-6 分钟）...
if not exist "%RELEASE_DIR%" mkdir "%RELEASE_DIR%"
set "NODE_ARG="
set "JDK_ARG="
for /f "delims=" %%i in ('docker image inspect node:22 --format "{{if .RepoDigests}}{{index .RepoDigests 0}}{{end}}" 2^>nul') do (
    if not "%%i"=="" set "NODE_ARG=--build-arg NODE_IMAGE=%%i"
)
for /f "delims=" %%i in ('docker image inspect eclipse-temurin:21-jdk-noble --format "{{if .RepoDigests}}{{index .RepoDigests 0}}{{end}}" 2^>nul') do (
    if not "%%i"=="" set "JDK_ARG=--build-arg JDK_IMAGE=%%i"
)
docker build %NODE_ARG% %JDK_ARG% -f "%MOBILE%\Dockerfile.apk" --output "type=local,dest=%RELEASE_DIR%" "%MOBILE%"
if errorlevel 1 (
    echo.
    echo [错误] APK 构建失败，请向上滚动查看报错信息。
    pause
    exit /b 1
)

echo.
echo ==================================================
echo   打包成功！安装包已输出至：
echo   %RELEASE_DIR%\eidolon-companion.apk
echo   电脑端启动后也可在「手机伴侣」弹窗里直接扫码下载。
echo ==================================================
echo.
pause
