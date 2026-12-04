@echo off
title Pavilion Bio-Sense — 3D Booth Visualizer
cd /d "%~dp0web-visualizer"
echo Starting Pavilion Bio-Sense 3D Visualizer on http://localhost:5173 ...
start "" "http://localhost:5173"
call npm run dev
pause
