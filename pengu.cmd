@echo off
setlocal
node "%~dp0tools\portable.mjs" %*
exit /b %errorlevel%
