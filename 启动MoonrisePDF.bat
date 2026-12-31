@echo off
chcp 65001 >nul
title MoonrisePDF 启动器
cd /d "%~dp0"

REM 1. 如果已经编译好原生 Windows 桌面端 (.exe)，直接毫秒级秒开
if exist "src-tauri\target\release\moonrise-pdf.exe" (
    start "" "src-tauri\target\release\moonrise-pdf.exe" %*
    exit /b 0
)

REM 2. 否则启动本地服务，并用独立应用窗口模式 (Edge App Mode) 打开
echo [MoonrisePDF] 正在启动简约学术 PDF 阅读器...
echo [提示] 如需编译原生 .exe/.msi 安装包，请运行 打包Windows桌面端.bat
echo.

start /b "" cmd /c "timeout /t 2 /nobreak >nul && (where msedge >nul 2>&1 && start "" msedge --app=http://localhost:1420 || start "" http://localhost:1420)"
call npm run dev
