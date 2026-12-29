@echo off
title NYC Metro Train Builder
setlocal
where py >nul 2>nul
if not errorlevel 1 (
    py -3 "%~dp0tools\launch_subway.py"
) else (
    where python >nul 2>nul
    if errorlevel 1 (
        echo Python 3 was not found. Install Python and try again.
        pause
        exit /b 1
    )
    python "%~dp0tools\launch_subway.py"
)
if errorlevel 1 (
    echo NYC Metro Train Builder could not start. See the error above.
    pause
    exit /b 1
)
endlocal
