@echo off
chcp 65001 >nul
title MoonrisePDF - Windows 原生桌面端打包工具
cd /d "%~dp0"

echo ==================================================
echo   MoonrisePDF Windows 原生桌面端 (.exe / .msi) 打包
echo ==================================================
echo.

where cargo >nul 2>&1
if %errorlevel% neq 0 (
    echo [缺失] 未检测到 Rust (cargo)。
    echo 请先在终端运行以下命令安装 Rust：
    echo     winget install Rustlang.Rustup
    echo.
    set /p INSTALL_RUST="是否现在自动执行 winget install Rustlang.Rustup ? (y/n): "
    if /i "%INSTALL_RUST%"=="y" (
        winget install Rustlang.Rustup
        echo 安装完成后请关闭并重新打开此脚本！
    )
    pause
    exit /b 1
)

echo [1/2] 正在编译前端与 Rust 原生桌面端（首次编译约需 2~5 分钟）...
call npm run tauri build
if %errorlevel% neq 0 (
    echo.
    echo [失败] 编译出错。若提示缺少 link.exe / MSVC，请先安装 Visual Studio C++ 生成工具：
    echo     winget install Microsoft.VisualStudio.2022.BuildTools
    echo （安装时请勾选“使用 C++ 的桌面开发”）
    pause
    exit /b 1
)

echo.
echo [2/2] 打包成功！正在打开安装包输出目录...
if exist "src-tauri\target\release\bundle" (
    explorer "src-tauri\target\release\bundle"
)
pause
