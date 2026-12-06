#!/data/data/com.termux/files/usr/bin/bash
# AVYRON Messenger — запуск в Termux на том же телефоне, где стоит Expo Go
set -e
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo ">> Устанавливаю Node.js..."
  pkg update -y && pkg install -y nodejs-lts
fi

# Переустанавливаем зависимости, если их нет или они от старой версии Expo
if ! grep -q '"version": "57.' node_modules/expo/package.json 2>/dev/null; then
  echo ">> Устанавливаю зависимости (первый раз 3-10 минут)..."
  rm -rf node_modules package-lock.json
  npm install --no-audit --no-fund
fi

echo ""
echo "=================================================="
echo " Когда появится QR-код:"
echo " 1) откройте Expo Go"
echo " 2) нажмите 'Enter URL manually'"
echo " 3) введите  exp://127.0.0.1:8081"
echo "=================================================="
echo ""
npx expo start --localhost
