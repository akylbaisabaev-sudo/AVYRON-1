@echo off
chcp 65001 >nul
title Сборка AVYRON для Android
cd /d "%~dp0"

echo.
echo  Сборка AVYRON для Android идёт на серверах Expo, это занимает 15-25 минут.
echo  Нужен бесплатный аккаунт на https://expo.dev (зарегистрируйтесь заранее).
echo  Когда сборка закончится, Expo покажет ссылку: откройте её на телефоне и установите AVYRON.
echo.

echo [1/4] Вход в аккаунт Expo
call npx --yes eas-cli@27 whoami >nul 2>&1
if errorlevel 1 call npx --yes eas-cli@27 login
call npx --yes eas-cli@27 whoami >nul 2>&1
if errorlevel 1 (
  echo.
  echo Не получилось войти в аккаунт Expo. Запустите файл ещё раз.
  pause
  exit /b 1
)

echo.
echo [2/4] Привязка проекта к вашему аккаунту
findstr /c:"projectId" app.json >nul 2>&1
if errorlevel 1 (
  call npx --yes eas-cli@27 init --force
  if errorlevel 1 goto :fail
) else (
  echo Уже привязан.
)

echo.
echo [3/4] Передача настроек из .env на серверы Expo
call npx --yes eas-cli@27 env:push --environment preview --path .env --force
if errorlevel 1 goto :fail

echo.
echo [4/4] Сборка. Можно закрыть окно, ссылка на сборку придёт и на почту.
call npx --yes eas-cli@27 build --profile preview --platform android
if errorlevel 1 goto :fail

echo.
echo Готово. Откройте ссылку со страницы сборки на телефоне и установите приложение.
pause
exit /b 0

:fail
echo.
echo Что-то пошло не так. Скопируйте текст ошибки выше и пришлите его в чат.
pause
exit /b 1
