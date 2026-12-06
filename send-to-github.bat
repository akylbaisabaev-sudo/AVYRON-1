@echo off
chcp 65001 >nul
title Отправка проекта AVYRON на GitHub
cd /d "%~dp0"
echo.
echo  Отправка проекта на GitHub (в ПРИВАТНЫЙ репозиторий)
echo  ---------------------------------------------------
echo  Сначала на github.com создайте ПУСТОЙ приватный репозиторий
echo  (Private, без README и без .gitignore) и скопируйте его ссылку.
echo.
where git >nul 2>nul
if errorlevel 1 (
  echo  Git не найден. Установите Git для Windows: https://git-scm.com
  pause
  exit /b 1
)
set /p URL= Вставьте ссылку на репозиторий (https://github.com/имя/репо.git): 
if "%URL%"=="" (
  echo  Ссылка не введена.
  pause
  exit /b 1
)
git config user.email >nul 2>nul
if errorlevel 1 git config user.email "akylbaisabaev@gmail.com"
git config user.name >nul 2>nul
if errorlevel 1 git config user.name "Akylbek Baisabaev"
git add -A
git diff --cached --quiet
if errorlevel 1 git commit -m "Save project"
git branch -M main
git remote remove origin >nul 2>nul
git remote add origin %URL%
git push -u origin main
if errorlevel 1 (
  echo.
  echo  Не получилось отправить. Если откроется окно входа GitHub, войдите в аккаунт и запустите файл ещё раз.
  pause
  exit /b 1
)
echo.
echo  Готово: проект сохранён на GitHub. Секретные файлы (.env, ключи подписи) не отправляются.
pause
