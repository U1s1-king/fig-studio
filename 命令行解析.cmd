@echo off
chcp 65001 >nul
setlocal
rem ============================================================
rem  Drag a .fig onto this file to decode it with the CLI.
rem  Output: <name>_解析 folder next to the .fig file.
rem  NOTE: keep this file ASCII-only (cmd.exe ANSI parsing issue).
rem ============================================================
set "HERE=%~dp0"
set "TARGET=%~1"
if "%TARGET%"=="" (
  echo.
  echo   Usage: drag a .fig file onto this file, or
  echo          %~nx0 "D:\path\to\file.fig"
  echo.
  pause
  exit /b 1
)
set "NODE=node"
where node >nul 2>nul
if errorlevel 1 (
  set "NODE="
  if exist "D:\za\APP\node-js\node.exe" set "NODE=D:\za\APP\node-js\node.exe"
  if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe"
  if not defined NODE (
    echo   Node.js 22 or newer not found.
    pause
    exit /b 1
  )
)
"%NODE%" "%HERE%src\cli\fig-decode.js" "%TARGET%"
if errorlevel 1 goto :done
"%NODE%" "%HERE%src\cli\analyze.js" "%~dp1%~n1_解析"
:done
echo.
echo   Done. Press any key to close...
pause >nul
