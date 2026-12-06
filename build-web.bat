@echo off
chcp 65001 >nul
title Сборка веб-версии AVYRON
cd /d "%~dp0"
node build-web.js
echo.
pause
