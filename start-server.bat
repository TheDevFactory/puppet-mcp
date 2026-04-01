@echo off
title Puppet MCP Server

cd /d "%~dp0"

:: ── Configuration (edit these values) ────────────────────────────────
set PUPPET_HOST=your-puppet-server.example.com
set PUPPET_TOKEN=your-api-token-here
:: ─────────────────────────────────────────────────────────────────────

echo Starting Puppet MCP Server...
echo   PUPPET_HOST  = %PUPPET_HOST%
echo   PUPPET_TOKEN = %PUPPET_TOKEN:~0,8%********
echo.
echo Press Ctrl+C to stop.
echo.

npm run web:build
