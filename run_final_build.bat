@echo off
echo === BACKEND PRODUCTION BUILD ===
cd /d "C:\Users\Rameshwar\OneDrive\Documents\Rama\AI_Tool\backend"
node_modules\.bin\tsc.cmd 2>&1
set BACK_EXIT=%ERRORLEVEL%
echo Backend Build Exit: %BACK_EXIT%

echo.
echo === FRONTEND PRODUCTION BUILD ===
cd /d "C:\Users\Rameshwar\OneDrive\Documents\Rama\AI_Tool\frontend"
node_modules\.bin\next.cmd build 2>&1
set FRONT_EXIT=%ERRORLEVEL%
echo.
echo Frontend Build Exit: %FRONT_EXIT%
