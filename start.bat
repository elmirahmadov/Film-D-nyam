@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js bulunamadi. https://nodejs.org adresinden kur.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Bagimliliklar yukleniyor...
  call npm install
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
echo Birlikte Izle basliyor. Tarayicida http://localhost:3000 adresini ac.
call npm start
pause
