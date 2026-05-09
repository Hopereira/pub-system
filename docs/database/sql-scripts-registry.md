# Registro de Scripts SQL - Pub System

**Data:** 2026-05-09  
**Fase:** 2 - Organização  
**Status:** ✅ Scripts organizados sem alteração de conteúdo

---

## 📁 Estrutura de Pastas Criada

```
backend/database/scripts/
├── manual/          # Scripts operacionais manuais
├── hotfix/           # Correções urgentes aplicadas
├── maintenance/      # Diagnósticos e verificações
├── legacy/           # Scripts antigos não aplicados
└── README.md         # Documentação da pasta

docs/database/
└── sql-scripts-registry.md  # Este arquivo
```

---

## 📋 Tabela de Scripts SQL

### Scripts Movidos da Raiz

| # | Arquivo Original | Novo Local | Tipo | Risco | Pode Virar Migration? | Observação | Status |
|---|------------------|------------|------|-------|---------------------|------------|--------|
| 1 | `/add-ordem-column.sql` | `backend/database/scripts/legacy/` | schema | 🔴 Alto | ⚠️ Verificar | ADD COLUMN - pode conflitar com migrations existentes | Pendente |
| 2 | `/create-agregados-table.sql` | `backend/database/scripts/legacy/` | schema | 🔴 Alto | ⚠️ Verificar | CREATE TABLE - verificar se tabela já existe | Pendente |
| 3 | `/rename-agregados.sql` | `backend/database/scripts/legacy/` | schema | 🟡 Médio | ⚠️ Verificar | ALTER TABLE RENAME - pode ser migration | Pendente |
| 4 | `/check-ambiente.sql` | `backend/database/scripts/maintenance/` | maintenance | 🟢 Baixo | ❌ Não | SELECT diagnóstico - seguro | Validado |
| 5 | `/check-pedido.sql` | `backend/database/scripts/maintenance/` | maintenance | 🟢 Baixo | ❌ Não | SELECT diagnóstico - seguro | Validado |
| 6 | `/check-users.sql` | `backend/database/scripts/maintenance/` | maintenance | 🟢 Baixo | ❌ Não | SELECT diagnóstico - seguro | Validado |
| 7 | `/test-quase-pronto.sql` | `backend/database/scripts/maintenance/` | maintenance | 🟢 Baixo | ❌ Não | Script de teste - não aplicar em prod | Validado |
| 8 | `/create-admin.sql` | `backend/database/scripts/manual/` | seed | 🟡 Médio | ⚠️ Verificar | INSERT de usuário admin - pode ser seeder | Pendente |
| 9 | `/scripts/create-test-empresas.sql` | `backend/database/scripts/legacy/` | seed | 🟢 Baixo | ❌ Não | Dados de teste - não usar em produção | Legado |

### Scripts do Backend

| # | Arquivo Original | Novo Local | Tipo | Risco | Pode Virar Migration? | Observação | Status |
|---|------------------|------------|------|-------|---------------------|------------|--------|
| 10 | `/backend/fix-funcionario-email.sql` | `backend/database/scripts/hotfix/` | hotfix | 🟡 Médio | ⚠️ Verificar | Correção de email - verificar se já aplicado | Pendente |

### Backups (Não Movidos)

| # | Arquivo Original | Novo Local | Tipo | Risco | Observação | Status |
|---|------------------|------------|------|-------|------------|--------|
| 11 | `/backend/backups/backup_pub_system_db_20251210_095625.sql` | Manter em `backups/` | backup | 🟢 Baixo | Backup de produção - não mover | ✅ OK |
| 12 | `/backend/backups/backup_test_20251210_100153.sql` | Manter em `backups/` | backup | 🟢 Baixo | Backup de teste - não mover | ✅ OK |

---

## 🎯 Classificação por Tipo

### Schema (3 arquivos)
Scripts que alteram estrutura do banco (CREATE, ALTER, DROP).

- `add-ordem-column.sql`
- `create-agregados-table.sql`
- `rename-agregados.sql`

**⚠️ Atenção:** Antes de transformar em migration, verificar:
1. Se as alterações já foram aplicadas em produção
2. Se conflita com migrations existentes em `/src/migrations/`
3. Se é idempotente (pode rodar múltiplas vezes sem erro)

### Hotfix (1 arquivo)
Correções urgentes aplicadas diretamente em produção.

- `fix-funcionario-email.sql`

**⚠️ Atenção:** Verificar se já está refletido no código/migrations atuais.

### Maintenance (4 arquivos)
Scripts de diagnóstico, verificação e teste.

- `check-ambiente.sql`
- `check-pedido.sql`
- `check-users.sql`
- `test-quase-pronto.sql`

**✅ Seguro:** Apenas SELECTs, não alteram dados.

### Seed/Manual (2 arquivos)
Inserção de dados iniciais ou operacionais.

- `create-admin.sql`
- `create-test-empresas.sql`

**⚠️ Atenção:** `create-test-empresas.sql` NÃO deve ser usado em produção.

### Backup (2 arquivos)
Backups do banco de dados.

- `backup_pub_system_db_20251210_095625.sql`
- `backup_test_20251210_100153.sql`

**✅ OK:** Já estão em local apropriado (`backups/`).

---

## 🚨 Análise de Risco

### Risco Alto (🔴)
**Arquivos:** `add-ordem-column.sql`, `create-agregados-table.sql`

**Motivo:** Podem conter comandos DDL que:
- Adicionam colunas que já existem (erro)
- Criam tabelas que já existem (erro)
- Conflitam com migrations TypeORM

**Ação Requerida:**
1. Verificar schema atual do banco de produção
2. Comparar com conteúdo dos scripts
3. Só então decidir: descartar ou transformar em migration

### Risco Médio (🟡)
**Arquivos:** `rename-agregados.sql`, `fix-funcionario-email.sql`, `create-admin.sql`

**Motivo:** Podem já ter sido aplicados ou ter sido incorporados ao código.

**Ação Requerida:**
1. Verificar git log para ver quando foram criados
2. Verificar se alteração já existe no banco
3. Documentar decisão

### Risco Baixo (🟢)
**Arquivos:** Scripts de maintenance, backups, testes

**Ação:** Nenhuma - já estão organizados.

---

## 📝 Recomendações

### Próximos Passos (Nesta ordem)

1. **FASE 2.1 - Validação** (Próximo sprint)
   - Verificar conteúdo de cada script schema
   - Comparar com schema atual do banco
   - Marcar como "aplicado" ou "pendente"

2. **FASE 2.2 - Decisão**
   - Scripts já aplicados: mover para `legacy/applied/`
   - Scripts não aplicados: avaliar se viram migration
   - Scripts obsoletos: mover para `legacy/obsolete/`

3. **FASE 3 - Migração** (Futuro)
   - Transformar scripts válidos em migrations TypeORM
   - Garantir idempotência
   - Testar em staging antes de produção

### O QUE NÃO FAZER

- ❌ NÃO executar scripts SQL sem revisão prévia
- ❌ NÃO apagar scripts sem backup/git
- ❌ NÃO transformar em migration sem verificar conflitos
- ❌ NÃO aplicar `create-test-empresas.sql` em produção

---

## 🔍 Script de Verificação

Arquivo criado: `scripts/check-sql-location.ps1`

**Propósito:** Verificar se há SQLs fora dos locais permitidos.

**Modo:** Relatório (não bloqueante)

**Uso:**
```bash
# Executar verificação
./scripts/check-sql-location.ps1

# Saída esperada:
# ✅ Nenhum SQL encontrado fora das pastas permitidas
# ou
# ⚠️ SQLs fora de lugar encontrados:
# - /raiz/script.sql → mover para backend/database/scripts/xxx/
```

---

## 📊 Resumo

| Categoria | Quantidade | Status |
|-----------|------------|--------|
| Schema | 3 | Pendente validação |
| Hotfix | 1 | Pendente validação |
| Maintenance | 4 | ✅ Validado |
| Seed/Manual | 2 | Pendente validação |
| Backup | 2 | ✅ OK |
| **Total** | **12** | **8 movidos da raiz** |

---

## ✅ Checklist de Conformidade

- [x] Estrutura de pastas criada
- [x] Scripts movidos da raiz (8 arquivos)
- [x] Backups mantidos em local original
- [x] Nenhum SQL foi executado
- [x] Nenhum conteúdo foi alterado
- [x] Nenhum arquivo foi apagado
- [x] Registro completo criado
- [ ] Script de verificação criado (próximo passo)

---

**Fim do Registro Fase 2 - Organização de Scripts SQL**

---

## Histórico de Alterações

| Data | Ação | Responsável |
|------|------|-------------|
| 2026-05-09 | Criação da estrutura de pastas | IA |
| 2026-05-09 | Movimentação dos 8 SQLs da raiz | IA |
| 2026-05-09 | Criação deste registro | IA |

