@echo off
rem Locate a Node.js runtime and return it in the NODE variable.
rem Call this helper from another batch file: call "%~dp0find-node.cmd"
set "NODE="
for /f "delims=" %%i in ('where node 2^>nul') do if not defined NODE set "NODE=%%i"
if not defined NODE if exist "%APPDATA%\Antigravity\bin\agy-node.cmd" set "NODE=%APPDATA%\Antigravity\bin\agy-node.cmd"
if not defined NODE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE=%LOCALAPPDATA%\Programs\nodejs\node.exe"
if not defined NODE if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "NODE=%ProgramFiles(x86)%\nodejs\node.exe"
if not defined NODE if exist "%USERPROFILE%\scoop\shims\node.exe" set "NODE=%USERPROFILE%\scoop\shims\node.exe"
if not defined NODE if exist "%USERPROFILE%\.volta\bin\node.exe" set "NODE=%USERPROFILE%\.volta\bin\node.exe"
if not defined NODE if exist "%APPDATA%\nvm\node.exe" set "NODE=%APPDATA%\nvm\node.exe"
if not defined NODE (
  for /d %%d in ("%LOCALAPPDATA%\Doubao\User Data\sandbox_runtime\bases\*") do (
    if exist "%%d\node\node.exe" set "NODE=%%d\node\node.exe"
  )
)
if not defined NODE (
  for /d %%d in ("%USERPROFILE%\AppData\Local\Doubao\User Data\sandbox_runtime\bases\*") do (
    if exist "%%d\node\node.exe" set "NODE=%%d\node\node.exe"
  )
)
if not defined NODE exit /b 1
exit /b 0