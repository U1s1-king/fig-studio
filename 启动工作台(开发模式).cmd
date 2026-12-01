@echo off
chcp 65001 >nul
setlocal
rem ============================================================
rem  Figma .fig studio - development mode (runs from source)
rem  Double-click: starts local server and opens the app window.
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
"%NODE%" "%HERE%src\server.js" %*
if errorlevel 1 (
  echo.
  echo   Server exited with an error. See messages above.
  pause
)
