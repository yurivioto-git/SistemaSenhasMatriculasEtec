@echo off
chcp 65001 > nul
title Sistema de Senhas de Matricula
cd /d "%~dp0\.."

where node > nul 2>&1
if errorlevel 1 (
  echo [ERRO] Node.js nao encontrado. Instale o Node.js 24+ e tente novamente.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Instalando dependencias pela primeira vez...
  call npm install
  if errorlevel 1 (
    echo [ERRO] Falha ao instalar dependencias.
    pause
    exit /b 1
  )
)

if not exist "dist\server\index.js" (
  echo Compilando sistema pela primeira vez...
  call npm run build
  if errorlevel 1 (
    echo [ERRO] Falha ao compilar o sistema.
    pause
    exit /b 1
  )
)

echo Iniciando servidor na porta 3000...
echo Pressione CTRL+C para encerrar.
node --no-warnings=ExperimentalWarning dist\server\index.js
pause
