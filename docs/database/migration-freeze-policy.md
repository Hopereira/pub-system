# Política de Congelamento de Migrations - Pub System

**Versão:** 1.0  
**Data:** 2026-05-09  
**Status:** ATIVA

---

## 📍 Resumo Executivo

A partir de **2026-05-09**, apenas uma pasta de migrations está ativa. Todas as outras pastas foram **CONGELADAS** para evitar divergência e inconsistências.

---

## 📁 Estrutura Oficial

### ✅ Pasta Ativa (ÚNICA PERMITIDA)

```
backend/src/database/migrations/
```

**Configuração TypeORM:**
```typescript
// backend/src/database/data-source.ts
migrations: [
  path.join(__dirname, 'migrations', '**', '*.{ts,js}'),
],
```

### ❌ Pastas Congeladas (NÃO USAR)

| Pasta | Status | Motivo |
|-------|--------|--------|
| `backend/src/migrations/` | 🚫 CONGELADA | Legado - contém 6 migrations em análise |
| `backend/src/database/migrations_backup/` | 🚫 CONGELADA | Backup - contém 11 migrations de backup |
| `backend/src/database/migrations_old/` | 🚫 CONGELADA | Legado - contém 8 migrations antigas |

---

## 🚫 O QUE É PROIBIDO

### NUNCA faça isto:

- ❌ Criar novas migrations em pastas congeladas
- ❌ Mover migrations entre pastas congeladas
- ❌ Modificar migrations existentes em pastas congeladas
- ❌ Executar migrations de pastas congeladas
- ❌ Apagar migrations sem aprovação do DBA
- ❌ Renomear arquivos de migration
- ❌ Alterar timestamps de migrations
- ❌ Criar novas pastas de migrations

**⚠️ Consequências de violação:**
- TypeORM pode não encontrar migrations
- Deploy pode falhar
- Banco de produção pode ficar inconsistente
- Rollback pode ser impossível

---

## ✅ COMO CRIAR NOVA MIGRATION

### Passo 1: Verifique se está na pasta correta

```bash
pwd
# Deve estar em: backend/
```

### Passo 2: Gere a migration usando o comando oficial

```bash
cd backend
npm run typeorm:migration:generate -- src/database/migrations/NomeDescritivoDaMigration
```

**Exemplos de nomes bons:**
- `AddColunaPrecoToProdutos`
- `CreateIndexEmailClientes`
- `FixForeignKeyPedidos`

**Nomes ruins (evitar):**
- `Migration1`, `Migration2` (não descritivo)
- `Fix`, `Update` (vago)
- `test`, `temp` (temporário)

### Passo 3: Verifique o conteúdo gerado

```bash
cat src/database/migrations/[timestamp]-NomeDescritivoDaMigration.ts
```

**Verifique:**
- A migration faz o que você espera?
- Tem `up()` e `down()`?
- O `down()` realmente reverte a mudança?

### Passo 4: Execute localmente para testar

```bash
# Rodar migrations
npm run migration:run

# Verificar status
npm run typeorm:migration:show
```

### Passo 5: Commit e push

```bash
git add src/database/migrations/
git commit -m "migration: descrição clara do que faz"
git push
```

---

## 🔍 COMO INVESTIGAR MIGRATION ANTIGA

### Se você encontrar uma migration em pasta congelada:

**NÃO EXECUTE!** Siga este processo:

#### 1. Consulte o Registro

```bash
cat docs/database/migration-registry.md
```

Procure pelo timestamp da migration (ex: `1746970000000`).

#### 2. Verifique se está no banco

```bash
# Após confirmar que deseja conectar:
npm run migration:check:prod
# Digite "sim-conectar" quando solicitado
```

#### 3. Entenda o Status

| Se a migration está... | E no banco... | Ação |
|------------------------|---------------|------|
| Em pasta congelada | ✅ Aplicada | Não fazer nada (já está no banco) |
| Em pasta congelada | ❌ Não aplicada | Consultar DBA antes de prosseguir |
| Na pasta oficial | ✅ Aplicada | ✅ OK - estado correto |
| Na pasta oficial | ❌ Não aplicada | Executar quando aprovado |

#### 4. Não decida sozinho

Se encontrar inconsistências:
1. Documente o que encontrou
2. Consulte `docs/database/migration-consolidation-plan.md`
3. Fale com o DBA ou líder técnico
4. NÃO execute ação corretiva sem aprovação

---

## 🛡️ Procedimentos de Segurança

### Antes de Qualquer Ação em Migrations

- [ ] Verifique se está na pasta oficial
- [ ] Leu `docs/database/migration-freeze-policy.md`
- [ ] Consultou `docs/database/migration-registry.md`
- [ ] Rodou `npm run migration:check`
- [ ] Tem backup do banco (se for executar)
- [ ] Tem aprovação do DBA (se for alterar pastas congeladas)

### Rollback de Migration (Emergência)

Se uma migration quebrar em produção:

```bash
# 1. Identificar qual migration falhou
npm run typeorm:migration:show

# 2. Preservar schema e preparar uma migration corretiva forward-only revisada.
# Nunca apagar migrations aplicadas nem editar o histórico.

# 3. Se necessário, restaurar backup do banco
# (consultar docs/infra/backup-restore.md)
```

---

## 📊 Resumo do Congelamento

| Pasta | Quantidade | Status | Próxima Ação |
|-------|------------|--------|--------------|
| `database/migrations/` | 10 | ✅ Ativa | Usar para novas migrations |
| `src/migrations/` | 6 | 🚫 Congelada | Aguardando consolidação |
| `database/migrations_backup/` | 11 | 🚫 Congelada | Aguardando validação |
| `database/migrations_old/` | 8 | 🚫 Congelada | Aguardando validação |
| **Total** | **35** | - | - |

---

## 📚 Documentação Relacionada

- **Registro completo:** `docs/database/migration-registry.md`
- **Plano de consolidação:** `docs/database/migration-consolidation-plan.md`
- **Este documento:** `docs/database/migration-freeze-policy.md`
- **Configuração TypeORM:** `backend/src/database/data-source.ts`

---

## 🆘 Emergência

Se algo deu errado com migrations:

1. **Não entre em pânico**
2. Verifique logs do erro
3. Consulte `docs/database/migration-consolidation-plan.md` - seção "Rollback Plan"
4. Contate DBA ou líder técnico imediatamente
5. Documente o ocorrido

---

## 📅 Histórico de Alterações

| Data | Versão | Ação | Responsável |
|------|--------|------|-------------|
| 2026-05-09 | 1.0 | Criação da política de congelamento | IA - Fase 3A |

---

**Fim do Documento**

