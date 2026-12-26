@echo off
setlocal
set "PORT=8001"
set "URL=http://127.0.0.1:%PORT%/"

for %%I in ("%~dp0.") do set "ROOT=%%~fI"

if not exist "%ROOT%\index.html" (
    echo Could not find index.html beside this launcher.
    pause
    exit /b 1
)

where py >nul 2>nul
if errorlevel 1 (
    echo Python launcher "py" was not found.
    pause
    exit /b 1
)

start "Subway local server" /min /D "%ROOT%" py -m http.server %PORT% --bind 127.0.0.1
timeout /t 2 /nobreak >nul
start "" "%URL%"
endlocal