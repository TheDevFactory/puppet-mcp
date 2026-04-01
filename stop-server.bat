@echo off

:: ── Configuration (must match the port used by start-server.bat) ────
set PORT=3000
:: ─────────────────────────────────────────────────────────────────────

echo Stopping Puppet MCP Server...

for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":%PORT%.*LISTENING"') do (
    echo Killing process %%a on port %PORT%
    taskkill /F /PID %%a
)

echo Done.
