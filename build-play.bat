@echo off
chcp 65001 >nul
title Сборка AVYRON для Google Play (.aab)
cd /d "%~dp0"

echo.
echo  Сборка файла .aab для Google Play идёт на серверах Expo, 15-25 минут.
echo  Готовый файл скачайте по ссылке в конце и загрузите в Play Console (Тестирование - Закрытое).
echo.

echo [1/3] Вход в аккаунт Expo
call npx --yes eas-cli@27 whoami >nul 2>&1
if errorlevel 1 call npx --yes eas-cli@27 login
call npx --yes eas-cli@27 whoami >nul 2>&1
if errorlevel 1 (
  echo Не получилось войти в аккаунт Expo. Запустите файл ещё раз.
  pause
  exit /b 1
)

echo.
echo [2/3] Передача настроек из .env на серверы Expo
call npx --yes eas-cli@27 env:push --environment production --path .env --force
if errorlevel 1 goto :fail

echo.
echo [3/3] Сборка .aab (подпись ключом Google Play создаст Expo сам, на вопросы отвечайте Y)
call npx --yes eas-cli@27 build --profile production --platform android
if errorlevel 1 goto :fail

echo.
echo Готово. Скачайте .aab по ссылке выше.
pause
exit /b 0

:fail
echo.
echo Что-то пошло не так. Сделайте скриншот окна и пришлите мне.
pause
exit /b 1
