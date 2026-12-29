@echo off
cd /d "C:\Users\Rameshwar\OneDrive\Documents\Rama\AI_Tool\backend"
echo === BACKEND BUILD ===
node_modules\.bin\tsc.cmd 2>&1
set BACKEND_EXIT=%ERRORLEVEL%
echo.
echo === BACKEND BUILD EXIT: %BACKEND_EXIT% ===
