@echo off

echo Menjalankan server...
start cmd /k "cd /d D:\project\web_talkie && node server.js"

timeout /t 3 >nul

echo Menjalankan ngrok...
start cmd /k "cd /d D:\project\web_talkie && ngrok http 3000"