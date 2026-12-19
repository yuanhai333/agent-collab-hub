@echo off
rem Open the cross-platform agent collaboration hub: locate Node.js, start Hub if needed, then open dashboard in browser.
setlocal
set "ROOT=%~dp0"
call "%ROOT%collab-kit\find-node.cmd"
if errorlevel 1 (
  echo [collab] Node.js 18+ not found. Please install Node.js, or make sure the Doubao/Antigravity runtime is installed.
  echo [collab] Also tried: Antigravity agy-node, Program Files nodejs, Doubao sandbox_runtime node.
  pause
  exit /b 1
)
if /i "%NODE:~-4%"==".cmd" (
  call "%NODE%" "%ROOT%collab-kit\launch.mjs" %*
) else (
  "%NODE%" "%ROOT%collab-kit\launch.mjs" %*
)
if errorlevel 1 (
  echo [collab] Failed to open collaboration hub.
  pause
  exit /b 1
)
endlocal