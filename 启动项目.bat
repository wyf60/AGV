@echo off
chcp 65001 >nul 2>nul
title AI Drama Platform
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1"
