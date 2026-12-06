@echo off
rem SmartDispatch Bridge - doble clic. Solo lectura, solo 127.0.0.1 (ver sd-bridge.ps1).
title SmartDispatch Bridge
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0sd-bridge.ps1"
echo.
echo El Bridge se detuvo.
pause
