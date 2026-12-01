@echo off
chcp 65001 >nul
setlocal
rem ============================================================
rem  Install to Start Menu + Desktop (current user, no admin).
rem  NOTE: keep this file ASCII-only (cmd.exe ANSI parsing issue).
rem ============================================================
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\install.ps1"
echo.
pause
