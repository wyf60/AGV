@echo off
chcp 65001 >nul 2>nul
title AI Drama Platform - Dev Mode
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-dev.ps1"
