@echo off
rem Board-Maske: Sync einrichten (Doppelklick). Weitere Angaben werden durchgereicht, z. B. -Mit GERAETE-ID
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0sync_einrichten.ps1" %*
pause
