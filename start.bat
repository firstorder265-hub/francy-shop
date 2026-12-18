@echo off
title Vastra Fashion Store Server
cd /d "%~dp0"
echo Starting Vastra Fashion Store...
echo.
echo Storefront : http://localhost:3000/
echo Admin Panel: http://localhost:3000/admin
echo.
node server.js
pause
