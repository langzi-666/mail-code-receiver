@echo off
setlocal
cd /d "%~dp0"
if exist .env (
  node --env-file=.env server.js
) else (
  node server.js
)
endlocal
