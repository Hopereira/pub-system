#!/usr/bin/env pwsh
# Script para verificar migrations no banco local (Docker)
# Pub System - Fase 3B.1
# 
# Uso: .\scripts\check-migrations-local.ps1

$ErrorActionPreference = "Stop"

Write-Host "===========================================" -ForegroundColor Cyan
Write-Host "Verificação de Migrations - Banco Local" -ForegroundColor Cyan
Write-Host "===========================================" -ForegroundColor Cyan
Write-Host ""

# Configurar variáveis de ambiente para banco local (Docker)
$env:DB_HOST = "db"
$env:DB_USER = "postgres"
$env:DB_PASSWORD = "admin"
$env:DB_DATABASE = "pub_system_db"
$env:DB_PORT = "5432"

Write-Host "Configuração:" -ForegroundColor Yellow
Write-Host "  Host: $($env:DB_HOST)" -ForegroundColor White
Write-Host "  Usuário: $($env:DB_USER)" -ForegroundColor White
Write-Host "  Banco: $($env:DB_DATABASE)" -ForegroundColor White
Write-Host ""

# Navegar para o backend
$projectRoot = Split-Path $PSScriptRoot -Parent
$backendPath = Join-Path $projectRoot "backend"
Set-Location $backendPath

Write-Host "Executando verificação..." -ForegroundColor Cyan
Write-Host "Digite 'sim-conectar' quando solicitado" -ForegroundColor Yellow
Write-Host ""

# Executar o script de verificação
try {
    npm run migration:check:prod
} catch {
    Write-Host "❌ Erro durante execução: $_" -ForegroundColor Red
    exit 1
}

Write-Host ""
Write-Host "===========================================" -ForegroundColor Cyan
Write-Host "Verificação concluída" -ForegroundColor Cyan
Write-Host "===========================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "Próximo passo: Preencher relatório em:" -ForegroundColor Yellow
Write-Host "  docs/database/migration-production-comparison.md" -ForegroundColor White
Write-Host ""
