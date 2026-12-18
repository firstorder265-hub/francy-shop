@echo off
title Francy Shop Fashion Store Server
cd /d "%~dp0"
echo Starting Francy Shop (Backend + Frontend)...
echo.
echo Storefront : http://localhost:3000/
echo Admin Panel: http://localhost:3000/admin
echo.
node backend\server.js
pause
