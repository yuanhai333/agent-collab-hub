@echo off
rem collab-kit/test.cmd - run all tests\*.test.mjs (auto-detect node / agy-node)
setlocal enabledelayedexpansion
set "KIT=%~dp0"
set "ARGS="
for %%f in ("%KIT%tests\*.test.mjs") do set "ARGS=!ARGS! "%%f""
if "!ARGS!"=="" (
  echo [test.cmd] no tests\*.test.mjs found
  exit /b 1
)
where node >nul 2>nul
if %ERRORLEVEL%==0 (
  node --test !ARGS!
  exit /b !ERRORLEVEL!
)
if exist "%APPDATA%\Antigravity\bin\agy-node.cmd" (
  call "%APPDATA%\Antigravity\bin\agy-node.cmd" --test !ARGS!
  exit /b !ERRORLEVEL!
)
echo [test.cmd] Node.js runtime not found. 1>&2
exit /b 127
