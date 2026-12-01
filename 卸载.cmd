@echo off
chcp 65001 >nul
setlocal
rem ============================================================
rem  Uninstall shortcuts created by 安装到开始菜单.cmd
rem  NOTE: keep this file ASCII-only (cmd.exe ANSI parsing issue).
rem ============================================================
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\uninstall.ps1"
echo.
pause
