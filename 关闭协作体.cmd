@echo off
rem Stop the collaboration hub (and project watchers) started for this folder.
setlocal
echo [collab] Stopping collaboration hub ...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0collab-kit\stop-hub.ps1"
set "RC=%ERRORLEVEL%"
if not "%1"=="--nopause" pause
endlocal & exit /b %RC%