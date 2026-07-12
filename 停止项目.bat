@echo off
chcp 65001 >nul 2>nul
title AI DuanJu Platform - Stop
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0stop.ps1" -IncludeWhisper -IncludeIOPaint
pause
