@echo off
chcp 65001 >nul
title Проверка базы AVYRON
cd /d "%~dp0"
node check-db.js
echo.
pause
