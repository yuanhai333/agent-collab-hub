@echo off
rem collab-kit/start-hub.cmd — 启动本地实时看板服务（保持本窗口开着即可；关闭窗口=停止服务）
setlocal
where node >nul 2>nul
if %errorlevel%==0 (
  node "%~dp0hub.mjs" %*
) else (
  "%APPDATA%\Antigravity\bin\agy-node.cmd" "%~dp0hub.mjs" %*
)
endlocal