@echo off
cd /d "C:\Users\Rameshwar\OneDrive\Documents\Rama\AI_Tool\backend"
echo === BACKEND TYPECHECK ===
node_modules\.bin\tsc.cmd --noEmit 2>&1
echo BACKEND_EXIT=%ERRORLEVEL%
cd /d "C:\Users\Rameshwar\OneDrive\Documents\Rama\AI_Tool\frontend"
echo === FRONTEND TYPECHECK ===
node_modules\.bin\tsc.cmd --noEmit 2>&1
echo FRONTEND_EXIT=%ERRORLEVEL%
