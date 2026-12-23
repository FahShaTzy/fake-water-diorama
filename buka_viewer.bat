@echo off
title Fake Game Water Diorama - Three.js Viewer
cd /d "%~dp0"
echo ======================================================
echo   Menjalankan Fake Water Diorama Three.js Viewer...
echo   Buka di browser: http://127.0.0.1:8766
echo   Tekan Ctrl+C atau tutup jendela ini untuk berhenti.
echo ======================================================
start "" "http://127.0.0.1:8766"
python -m http.server 8766 --bind 127.0.0.1
pause
