@echo off
setlocal
set "TOTEM_URL=%~1"
if "%TOTEM_URL%"=="" set "TOTEM_URL=http://localhost:3000/totem"

set "BROWSER="
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if "%BROWSER%"=="" if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if "%BROWSER%"=="" if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set "BROWSER=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if "%BROWSER%"=="" if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" set "BROWSER=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"

if "%BROWSER%"=="" (
  echo [ERRO] Google Chrome ou Microsoft Edge nao encontrado.
  echo Abra manualmente no navegador: %TOTEM_URL%
  pause
  exit /b 1
)

echo Abrindo Totem em modo quiosque com impressao silenciosa...
echo URL: %TOTEM_URL%
rem Perfil separado: com o navegador ja aberto, o --kiosk-printing seria ignorado.
start "" "%BROWSER%" --user-data-dir="%LOCALAPPDATA%\SenhasTotem" --no-first-run --no-default-browser-check --kiosk --kiosk-printing --noerrdialogs --disable-infobars "%TOTEM_URL%"
