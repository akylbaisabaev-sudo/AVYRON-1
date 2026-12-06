@echo off
chcp 65001 >nul
title Обновление AVYRON на телефоне
cd /d "%~dp0"

echo.
echo  Отправляет последние исправления на телефон без новой сборки, это занимает 1-2 минуты.
echo  Работает, если приложение уже установлено из сборки, сделанной через build-android.bat.
echo  Когда закончится: на телефоне полностью закройте AVYRON и откройте её дважды.
echo  Первый раз она скачает исправления, второй раз покажет их.
echo.
echo  Если менялись разрешения, модули или файл app.json, нужна новая сборка: build-android.bat.
echo.

set "MSG="
set /p MSG=Коротко, что исправлено, или просто Enter: 
if "%MSG%"=="" set "MSG=Исправления"

call npx --yes eas-cli@27 whoami >nul 2>&1
if errorlevel 1 call npx --yes eas-cli@27 login
call npx --yes eas-cli@27 whoami >nul 2>&1
if errorlevel 1 goto fail

call npx --yes eas-cli@27 update --channel preview --environment preview --platform android --message "%MSG%"
if errorlevel 1 goto fail

echo.
echo Готово. Теперь на телефоне закройте AVYRON и откройте её дважды.
pause
exit /b 0

:fail
echo.
echo Что-то пошло не так. Скопируйте текст ошибки выше и пришлите его в чат.
pause
exit /b 1
