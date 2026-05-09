#!/usr/bin/env pwsh
# Script para gerar relatório comparativo de migrations
# Pub System - Fase 3B.1
# 
# Uso:
#   ./scripts/generate-migration-report.ps1 -Environment staging
#   ./scripts/generate-migration-report.ps1 -Environment production
#
# Requer variáveis de ambiente configuradas para o ambiente alvo

param(
    [Parameter(Mandatory=$true)]
    [ValidateSet("staging", "production")]
    [string]$Environment,
    
    [switch]$SkipConfirmation = $false
)

$ErrorActionPreference = "Stop"

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "Relatório de Migrations - $Environment" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host ""

# Verificar se estamos na raiz do projeto
if (-not (Test-Path "backend/package.json")) {
    Write-Error "Execute este script na raiz do projeto pub-system"
    exit 1
}

# Verificar variáveis de ambiente necessárias
$requiredVars = @("DB_HOST", "DB_USER", "DB_PASSWORD", "DB_DATABASE")
$missingVars = @()

foreach ($var in $requiredVars) {
    if (-not [Environment]::GetEnvironmentVariable($var)) {
        $missingVars += $var
    }
}

if ($missingVars.Count -gt 0) {
    Write-Host "❌ Variáveis de ambiente não configuradas:" -ForegroundColor Red
    foreach ($var in $missingVars) {
        Write-Host "   - $var" -ForegroundColor Red
    }
    Write-Host ""
    Write-Host "Configure as variáveis para o ambiente $Environment:" -ForegroundColor Yellow
    Write-Host ""
    
    if ($Environment -eq "staging") {
        Write-Host "  [Environment]::SetEnvironmentVariable('DB_HOST', 'staging-db.pubsystem.com.br')"
        Write-Host "  [Environment]::SetEnvironmentVariable('DB_USER', 'postgres')"
        Write-Host "  [Environment]::SetEnvironmentVariable('DB_PASSWORD', '***')"
        Write-Host "  [Environment]::SetEnvironmentVariable('DB_DATABASE', 'pub_system_staging')"
    } else {
        Write-Host "  [Environment]::SetEnvironmentVariable('DB_HOST', '134.65.248.235')"
        Write-Host "  [Environment]::SetEnvironmentVariable('DB_USER', 'postgres')"
        Write-Host "  [Environment]::SetEnvironmentVariable('DB_PASSWORD', '***')"
        Write-Host "  [Environment]::SetEnvironmentVariable('DB_DATABASE', 'pub_system_db')"
    }
    Write-Host ""
    exit 1
}

Write-Host "✅ Variáveis de ambiente configuradas:" -ForegroundColor Green
Write-Host "   Host: $([Environment]::GetEnvironmentVariable('DB_HOST'))"
Write-Host "   Database: $([Environment]::GetEnvironmentVariable('DB_DATABASE'))"
Write-Host ""

# Confirmar execução
if (-not $SkipConfirmation) {
    $confirmation = Read-Host "⚠️  Isso vai conectar no banco de $Environment. Continuar? (digite 'sim-$Environment')"
    if ($confirmation -ne "sim-$Environment") {
        Write-Host "❌ Operação cancelada" -ForegroundColor Yellow
        exit 0
    }
}

# Executar o script de verificação
cd backend

try {
    Write-Host "🔍 Executando verificação..." -ForegroundColor Cyan
    Write-Host ""
    
    # Criar arquivo temporário para capturar saída
    $tempFile = [System.IO.Path]::GetTempFileName()
    
    # Executar e capturar saída
    npm run migration:check:prod 2>&1 | Tee-Object -FilePath $tempFile
    
    $exitCode = $LASTEXITCODE
    
    if ($exitCode -eq 0 -or $exitCode -eq 1) {
        # Copiar resultado para docs
        $outputFile = "../docs/database/migration-$Environment-comparison.md"
        $timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
        
        # Ler o conteúdo atual do relatório
        $reportContent = Get-Content $tempFile -Raw
        
        # Criar/atualizar relatório
        $header = @"
# Relatório Comparativo: Migrations Repositório × Banco de $Environment

**Data da Coleta:** $timestamp  
**Ambiente:** $Environment  
**Status:** ✅ Dados coletados do banco

---

## 📋 Resumo da Coleta

**Comando Executado:**
```bash
npm run migration:check:prod
```

**Resultado Bruto:**
``````
$reportContent
``````

---

## 🔍 Análise Detalhada

### Migrations no Banco ($Environment)

| # | Timestamp | Nome no Banco | Arquivo no Repo | Pasta | Hash | Status | Risco |
|---|-----------|---------------|-----------------|-------|------|--------|-------|
"@

        # Aqui seria preenchido com os dados parseados da saída
        # Por enquanto, deixamos como template
        $tableTemplate = @"
| 1 | | | | | | | |
| 2 | | | | | | | |
... (preencher com dados do banco)
"@

        $footer = @"

---

## 📊 Resumo

- **Total no banco:** 
- **Total no repo:** 35
- **Aplicadas e na pasta oficial:** 
- **Aplicadas mas fora da pasta oficial:** 
- **Duplicatas detectadas:** 

---

## 🎯 Recomendações

1. 
2. 
3. 

---

**Gerado por:** scripts/generate-migration-report.ps1  
**Data:** $timestamp

"@

        $fullContent = $header + $tableTemplate + $footer
        
        Set-Content -Path $outputFile -Value $fullContent
        
        Write-Host ""
        Write-Host "✅ Relatório salvo em: $outputFile" -ForegroundColor Green
        Write-Host ""
        Write-Host "⚠️  IMPORTANTE:" -ForegroundColor Yellow
        Write-Host "   Edite o arquivo para preencher a tabela com os dados reais do banco." -ForegroundColor Yellow
        
    } else {
        Write-Error "Falha ao executar verificação (exit code: $exitCode)"
    }
    
    # Limpar arquivo temporário
    Remove-Item $tempFile -ErrorAction SilentlyContinue
    
} catch {
    Write-Error "Erro durante execução: $_"
    exit 1
}

Write-Host ""
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "Concluído" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
