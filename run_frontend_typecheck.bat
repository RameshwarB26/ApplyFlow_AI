@echo off
cd /d "C:\Users\Rameshwar\OneDrive\Documents\Rama\AI_Tool\frontend"
echo === FRONTEND TYPECHECK ===
node_modules\.bin\tsc.cmd --noEmit 2>&1
set EXIT=%ERRORLEVEL%
echo.
echo === FRONTEND TYPECHECK EXIT: %EXIT% ===
