@echo off
chcp 65001 >nul
title AVYRON Messenger
cd /d "%~dp0"

rem --- Переустановка зависимостей, если стоит не та версия Expo ---
findstr /c:"\"version\": \"57." node_modules\expo\package.json >nul 2>&1
if errorlevel 1 (
  echo.
  echo Обновляю зависимости под Expo SDK 57. Это нужно один раз, подождите 2-5 минут...
  echo.
  if exist node_modules rmdir /s /q node_modules
  if exist package-lock.json del /q package-lock.json
  call npm install --no-audit --no-fund
)

rem --- Проверка ключей Supabase ---
if not exist .env (
  copy .env.example .env >nul
)
findstr /c:"your-project-id" .env >nul 2>&1
if not errorlevel 1 (
  echo.
  echo  ВНИМАНИЕ: в файле .env ещё не прописаны ключи Supabase.
  echo  Приложение запустится в демо-режиме: чаты будут только на этом устройстве.
  echo  Чтобы включить настоящую переписку, откройте .env и вставьте ключи.
  echo.
  pause
)

:MENU
cls
echo ============================================================
echo                  AVYRON MESSENGER 2.0
echo ============================================================
echo  [1] Телефон через туннель (--tunnel)  - работает через любую сеть
echo  [2] Веб-версия в браузере
echo  [3] Телефон по Wi-Fi (одна сеть с компьютером)
echo  [4] Очистить кэш и запустить (если что-то не обновилось)
echo  [5] Выход
echo ============================================================
set /p choice="Выберите 1-5 и нажмите Enter: "
if "%choice%"=="1" npx expo start --tunnel & pause & goto MENU
if "%choice%"=="2" npx expo start --web & pause & goto MENU
if "%choice%"=="3" npx expo start & pause & goto MENU
if "%choice%"=="4" npx expo start --clear & pause & goto MENU
if "%choice%"=="5" exit
goto MENU
