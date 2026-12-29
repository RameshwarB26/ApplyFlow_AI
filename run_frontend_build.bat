@echo off
cd /d "C:\Users\Rameshwar\OneDrive\Documents\Rama\AI_Tool\frontend"
echo === FRONTEND BUILD ===
node_modules\.bin\next.cmd build 2>&1
set EXIT=%ERRORLEVEL%
echo.
echo === FRONTEND BUILD EXIT: %EXIT% ===
