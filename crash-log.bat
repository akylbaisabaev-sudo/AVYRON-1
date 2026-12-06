@echo off
chcp 65001 >nul
title Журнал падения AVYRON
cd /d "%~dp0"

set "TOOLS=%LOCALAPPDATA%\nova-adb"
set "ADB=%TOOLS%\platform-tools\adb.exe"

echo.
echo  Этот файл снимает с телефона «журнал падения» и кладёт его в файлы crash.txt и full-log.txt.
echo  На компьютер ничего не устанавливается: инструмент Google лежит в одной служебной папке.
echo.
echo  Сначала на телефоне:
echo   1. Настройки - О телефоне - 7 раз нажмите на «Номер сборки».
echo   2. Настройки - Для разработчиков - включите «Беспроводная отладка».
echo      Телефон и компьютер должны быть в одной сети Wi-Fi.
echo   3. Нажмите на надпись «Беспроводная отладка», чтобы открыть её экран,
echo      и нажмите «Подключить устройство с помощью кода подключения».
echo      Окно с адресом и кодом оставьте открытым.
echo   Если у вас есть кабель, можно вместо этого включить «Отладку по USB» и подключить телефон.
echo.
pause

if exist "%ADB%" goto have
echo.
echo Скачиваю инструмент Google, около 7 МБ...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ProgressPreference='SilentlyContinue'; New-Item -ItemType Directory -Force -Path '%TOOLS%' | Out-Null; Invoke-WebRequest -UseBasicParsing 'https://dl.google.com/android/repository/platform-tools-latest-windows.zip' -OutFile '%TOOLS%\pt.zip'; Expand-Archive -Force -Path '%TOOLS%\pt.zip' -DestinationPath '%TOOLS%'"
if not exist "%ADB%" goto fail

:have
"%ADB%" start-server >nul 2>&1
echo.
set "PAIR="
set /p PAIR=Адрес из окна с кодом, например 192.168.1.5:37123 (если телефон на кабеле, просто Enter): 
if "%PAIR%"=="" goto waitdev
set "CODE="
set /p CODE=Шестизначный код из того же окна: 
"%ADB%" pair %PAIR% %CODE%
echo.
echo Теперь посмотрите на главный экран «Беспроводной отладки»: там написано «IP-адрес и порт».
set "CONN="
set /p CONN=Введите этот адрес с портом: 
"%ADB%" connect %CONN%

:waitdev
echo.
echo Жду телефон...
"%ADB%" wait-for-device
"%ADB%" logcat -b all -c
echo.
echo Телефон найден. Теперь на телефоне откройте AVYRON и дождитесь, пока она вылетит.
echo Потом вернитесь в это окно.
pause
"%ADB%" logcat -d -b crash > crash.txt
"%ADB%" logcat -d -v time > full-log.txt
echo.
echo Готово: файлы crash.txt и full-log.txt лежат в папке nova-app. Напишите в чат, что всё готово.
pause
exit /b 0

:fail
echo.
echo Не получилось скачать инструмент. Проверьте интернет и запустите файл ещё раз.
pause
exit /b 1
