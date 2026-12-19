@echo off
setlocal
set "SCRIPT=%~dp0collab.mjs"

where node >nul 2>nul
if %ERRORLEVEL%==0 goto :use_path_node
if exist "%APPDATA%\Antigravity\bin\agy-node.cmd" goto :use_agy_node
if exist "%ProgramFiles%\nodejs\node.exe" goto :use_prog_node

echo [collab.cmd] Node.js runtime not found ^(checked PATH, agy-node.cmd, ProgramFiles^). 1>&2
exit /b 127

:use_path_node
node "%SCRIPT%" %*
exit /b %ERRORLEVEL%

:use_agy_node
call "%APPDATA%\Antigravity\bin\agy-node.cmd" "%SCRIPT%" %*
exit /b %ERRORLEVEL%

:use_prog_node
"%ProgramFiles%\nodejs\node.exe" "%SCRIPT%" %*
exit /b %ERRORLEVEL%
