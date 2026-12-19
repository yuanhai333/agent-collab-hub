@echo off
setlocal
set "SRC=%~dp0"
set "DEST=%USERPROFILE%\.gemini\config\plugins\collab-hub"
if not exist "%DEST%" mkdir "%DEST%"
robocopy "%SRC:~0,-1%" "%DEST%" /E /XF install.cmd >nul
if %ERRORLEVEL% GEQ 8 (
  echo [install.cmd] Failed to install collab-hub plugin. 1>&2
  exit /b 1
)
echo [install.cmd] Installed collab-hub plugin to: %DEST%
exit /b 0
