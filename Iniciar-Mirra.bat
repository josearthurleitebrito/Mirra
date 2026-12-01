@echo off
chcp 65001 >nul
title Mirra — Cinema Cast (App Desktop)
cd /d "%~dp0"

if not exist "node_modules\electron\install.js" (
  echo [Mirra] Instalando dependencias pela primeira vez...
  call npm install
)

if not exist "node_modules\electron\dist\electron.exe" (
  echo [Mirra] Baixando motor nativo do Mirra Desktop...
  node "node_modules\electron\install.js"
)

echo [Mirra] Abrindo App Desktop do Mirra...
set ELECTRON_RUN_AS_NODE=
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0electron\main.js"
exit /b 0
