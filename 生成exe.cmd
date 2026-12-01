@echo off
chcp 65001 >nul
setlocal
rem ============================================================
rem  Build single-file exe: dist\Figma解析工作台.exe
rem  Requires Node.js 22+ and Windows .NET Framework 4.x (built in).
rem  NOTE: keep this file ASCII-only (cmd.exe ANSI parsing issue).
rem ============================================================
set "HERE=%~dp0"
set "NODE=node"
where node >nul 2>nul
if errorlevel 1 (
  set "NODE="
  if exist "D:\za\APP\node-js\node.exe" set "NODE=D:\za\APP\node-js\node.exe"
  if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe"
  if not defined NODE (
    echo.
    echo   Node.js 22 or newer not found. Install from https://nodejs.org/
    echo.
    pause
    exit /b 1
  )
)
"%NODE%" "%HERE%scripts\build.js"
echo.
echo   Done. Output: dist\Figma解析工作台.exe
pause
