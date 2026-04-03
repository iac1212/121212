@echo off
echo ===================================================
echo Crazy Gale App - Starting...
echo ===================================================
echo.
echo Installing dependencies...
call npm install
echo.
echo Starting the development server...
start http://localhost:3000
call npm run dev
pause
