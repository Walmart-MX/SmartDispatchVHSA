@echo off
rem SmartDispatch - programa la copia automatica del reporte de facturacion (una sola vez por equipo).
rem Corre todos los dias a las 21:10 y al iniciar sesion. Para quitarla: Copiar-Facturacion.ps1 -Desinstalar
title SmartDispatch - Activar copia automatica de facturacion
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Copiar-Facturacion.ps1" -Instalar
echo.
pause
