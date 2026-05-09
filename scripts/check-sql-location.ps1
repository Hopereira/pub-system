# Script de Verificação de Localização de SQL
# Pub System - Fase 2 Organização
# 
# PROPÓSITO: Verificar se há arquivos SQL fora das pastas permitidas
# MODO: Relatório (não bloqueante)
# 
# Uso: ./scripts/check-sql-location.ps1

param(
    [switch]$FailOnError = $false  # Mudar para $true quando quiser tornar bloqueante
)

$ErrorActionPreference = "Continue"

# Pastas permitidas para arquivos SQL
$allowedPaths = @(
    "backend\database\scripts\manual",
    "backend\database\scripts\hotfix",
    "backend\database\scripts\maintenance",
    "backend\database\scripts\legacy",
    "backend\src\database\migrations",
    "backend\src\migrations",
    "backend\backups",
    "scripts"  # Apenas para arquivos auxiliares
)

# Pastas proibidas (onde SQL não deve estar)
$forbiddenPaths = @(
    ".",                    # Raiz do projeto
    "frontend",             # Frontend não deve ter SQL
    "docs",                 # Docs é só documentação
    ".github",              # CI/CD
    ".windsurf"             # Workflows
)

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "Verificação de Localização de SQL" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host ""

$rootPath = (Get-Location).Path
$issuesFound = $false
$filesChecked = 0
$issues = @()

# Buscar todos os arquivos SQL
$sqlFiles = Get-ChildItem -Path $rootPath -Filter "*.sql" -Recurse -ErrorAction SilentlyContinue

foreach ($file in $sqlFiles) {
    $filesChecked++
    $relativePath = $file.FullName.Replace($rootPath, "").TrimStart("\")
    
    # Verificar se está em pasta permitida
    $isAllowed = $false
    foreach ($allowed in $allowedPaths) {
        if ($relativePath -like "*$allowed*") {
            $isAllowed = $true
            break
        }
    }
    
    # Verificar se está em pasta proibida
    $isForbidden = $false
    if (-not $isAllowed) {
        foreach ($forbidden in $forbiddenPaths) {
            if ($relativePath -like "*$forbidden*" -or 
                ($forbidden -eq "." -and $relativePath -notcontains "\")) {
                $isForbidden = $true
                break
            }
        }
    }
    
    if ($isForbidden -or -not $isAllowed) {
        $issuesFound = $true
        $issues += $relativePath
        
        Write-Host "⚠️  SQL fora de lugar: $relativePath" -ForegroundColor Yellow
        
        # Sugerir destino
        $suggestedPath = "backend\database\scripts\manual\"
        if ($relativePath -match "test|check|verify|diagnostic") {
            $suggestedPath = "backend\database\scripts\maintenance\"
        }
        elseif ($relativePath -match "fix|hotfix|urgent|emergency") {
            $suggestedPath = "backend\database\scripts\hotfix\"
        }
        elseif ($relativePath -match "create|alter|drop|table|column") {
            $suggestedPath = "backend\database\scripts\legacy\"
        }
        
        Write-Host "   → Sugestão: mover para $suggestedPath" -ForegroundColor Gray
    }
}

Write-Host ""
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "Resumo da Verificação" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "Arquivos verificados: $filesChecked" -ForegroundColor White

if ($issuesFound) {
    Write-Host "Problemas encontrados: $($issues.Count)" -ForegroundColor Red
    Write-Host ""
    Write-Host "⚠️  AÇÃO NECESSÁRIA:" -ForegroundColor Yellow
    Write-Host "Mova os arquivos listados acima para as pastas corretas:" -ForegroundColor Yellow
    Write-Host "   - backend\database\scripts\manual\    (operacionais)" -ForegroundColor Gray
    Write-Host "   - backend\database\scripts\hotfix\    (correções urgentes)" -ForegroundColor Gray
    Write-Host "   - backend\database\scripts\maintenance\ (diagnósticos)" -ForegroundColor Gray
    Write-Host "   - backend\database\scripts\legacy\    (schema antigo)" -ForegroundColor Gray
    Write-Host ""
    Write-Host "Consulte: docs\database\sql-scripts-registry.md" -ForegroundColor Gray
    
    if ($FailOnError) {
        exit 1
    }
}
else {
    Write-Host "✅ Nenhum SQL fora de lugar encontrado!" -ForegroundColor Green
    Write-Host "Todos os scripts estão em locais permitidos." -ForegroundColor Green
}

Write-Host ""

# Verificar estrutura de pastas
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "Verificação de Estrutura" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan

$requiredFolders = @(
    "backend\database\scripts\manual",
    "backend\database\scripts\hotfix",
    "backend\database\scripts\maintenance",
    "backend\database\scripts\legacy"
)

$missingFolders = @()
foreach ($folder in $requiredFolders) {
    if (-not (Test-Path $folder)) {
        $missingFolders += $folder
    }
}

if ($missingFolders.Count -gt 0) {
    Write-Host "⚠️  Pastas obrigatórias não encontradas:" -ForegroundColor Yellow
    foreach ($folder in $missingFolders) {
        Write-Host "   - $folder" -ForegroundColor Yellow
    }
}
else {
    Write-Host "✅ Estrutura de pastas completa" -ForegroundColor Green
}

Write-Host ""
Write-Host "==========================================" -ForegroundColor Cyan
