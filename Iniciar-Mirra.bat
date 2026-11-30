@echo off
chcp 65001 >nul
title Mirra — Espelhamento Local
cd /d "%~dp0"

if not exist "node_modules\" (
  echo [Mirra] Instalando dependencias pela primeira vez...
  call npm install
)

netstat -ano | findstr ":3000 " | findstr "LISTENING" >nul
if %errorlevel%==0 (
  echo [Mirra] Servidor ja esta ativo na porta 3000. Abrindo painel...
  start "" "http://localhost:3000/sender"
  exit /b 0
)

echo [Mirra] Iniciando servidor local e abrindo navegador...
start "" cmd /c "timeout /t 1 /nobreak >nul & start "" http://localhost:3000/sender"
node server.js
