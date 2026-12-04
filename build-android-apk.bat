@echo off
title Build Pavilion Bio-Sense Android APK
set "JAVA_HOME=C:\Program Files\Unity\Hub\Editor\6000.6.0f1\Editor\Data\PlaybackEngines\AndroidPlayer\OpenJDK"
set "PATH=%JAVA_HOME%\bin;%PATH%"
cd /d "%~dp0flutter-controller"
call flutter build apk --release
echo.
echo APK output: %~dp0flutter-controller\build\app\outputs\flutter-apk\app-release.apk
pause
