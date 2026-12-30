@echo off
setlocal
cd /d "%~dp0" || exit /b 1
if not exist "%~dp0strumenti\guida.ps1" (
  echo Prima estrai TUTTO lo ZIP in una cartella del computer. Non avviare il file dentro lo ZIP.
  pause
  exit /b 1
)
if /i "%~1"=="tecnico" (
  powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0strumenti\installa.ps1" -Menu
  if errorlevel 1 echo Installazione o operazione NON completata. Usa la diagnostica oppure contatta il tecnico.
  pause
  exit /b
)
rem La guida si apre nel browser e lavora in sottofondo: questa finestra si chiude subito.
start "synk" /min powershell.exe -NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0strumenti\guida.ps1"
exit /b 0
