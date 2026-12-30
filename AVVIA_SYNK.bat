@echo off
setlocal
cd /d "%~dp0" || exit /b 1
if not exist "%~dp0strumenti\guida.ps1" (echo Prima estrai TUTTO lo ZIP in una cartella del computer. & pause & exit /b 1)
rem Accende synk in sottofondo e apre la dashboard. Se manca qualcosa la guida lo dice nel browser.
start "synk" /min powershell.exe -NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0strumenti\guida.ps1" -Accendi
exit /b 0
