@echo off
title Rebuild and Deploy Pavilion Bio-Sense to GitHub Pages
cd /d "%~dp0web-visualizer"
call npm run build
cd /d "%~dp0flutter-controller"
call flutter build web --release --base-href "/pavilion-bio-sense/controller/"
cd /d "%~dp0"
rmdir /s /q docs 2>nul
mkdir docs\controller
xcopy /E /I /Y web-visualizer\dist docs
xcopy /E /I /Y flutter-controller\build\web docs\controller
type nul > docs\.nojekyll
git add docs
git commit -m "Deploy updated visualizer and Flutter web controller"
git push
echo Deployed to https://kingxxxcode.github.io/pavilion-bio-sense/
pause
