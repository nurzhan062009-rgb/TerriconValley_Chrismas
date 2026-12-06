@echo off
setlocal
cd /d "%~dp0"
title Pod Yolkoy
start "" "http://127.0.0.1:4173/"
node local.mjs
if errorlevel 1 pause
