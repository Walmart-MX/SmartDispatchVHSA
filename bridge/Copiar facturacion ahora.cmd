@echo off
rem SmartDispatch - copia el reporte de facturacion de los ultimos dias a una carpeta local.
rem Solo lectura sobre EMAIL_PROD (ver Copiar-Facturacion.ps1).
title SmartDispatch - Copiar facturacion
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Copiar-Facturacion.ps1"
echo.
pause
