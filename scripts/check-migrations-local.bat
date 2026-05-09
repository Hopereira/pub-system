@echo off
REM Script para verificar migrations no banco local (Docker)
REM Pub System - Fase 3B.1

echo ===========================================
echo Verificacao de Migrations - Banco Local
echo ===========================================
echo.

REM Configurar variaveis de ambiente para banco local
set DB_HOST=db
set DB_USER=postgres
set DB_PASSWORD=admin
set DB_DATABASE=pub_system_db
set DB_PORT=5432

echo Configuracao:
echo   Host: %DB_HOST%
echo   Usuario: %DB_USER%
echo   Banco: %DB_DATABASE%
echo.

cd backend

echo Executando verificacao...
echo Digite "sim-conectar" quando solicitado
echo.

npm run migration:check:prod

echo.
echo ===========================================
echo Verificacao concluida
echo ===========================================

pause
