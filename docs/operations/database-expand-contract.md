# Política de Database — Expand and Contract

**Operações de Emergência — Migrations Compatíveis com Rollback**

---

## TL;DR

| Ação | Deploy 1 (Expand) | Deploy 2 (Migrate) | Deploy 3 (Contract) |
|------|-------------------|-------------------|---------------------|
| **Adicionar coluna** | `ADD COLUMN new_col` (nullable) | Código escreve em `new_col` | — |
| **Renomear coluna** | `ADD COLUMN new_name`, manter `old_name` | Código duplo write | `DROP COLUMN old_name` |
| **Remover coluna** | Código para de usar | — | `DROP COLUMN` |
| **Mudar tipo** | `ADD COLUMN new_type` | Migrar dados | `DROP COLUMN old` |

**Regra de Ouro:** NUNCA fazer mudanças destrutivas em produção em um único deploy.

---

## Contexto ZD2

A Fase ZD2 garante rollback rápido (segundos) via Blue-Green. Para que isso funcione:

- **O banco NUNCA é restaurado** durante rollback
- **Migrations destrutivas podem quebrar a versão anterior**
- **Expand-Contract permite rollback code-only seguro**

---

## Tipos de Mudança

### ✅ Permitido em Deploy Normal

```sql
-- Adicionar coluna (nullable ou com default)
ALTER TABLE users ADD COLUMN phone VARCHAR(20);
ALTER TABLE users ADD COLUMN created_at TIMESTAMP DEFAULT NOW();

-- Adicionar tabela nova
CREATE TABLE new_feature (
    id UUID PRIMARY KEY,
    name VARCHAR(255)
);

-- Adicionar índice
CREATE INDEX CONCURRENTLY idx_users_email ON users(email);

-- Adicionar valor a enum
ALTER TYPE order_status ADD VALUE 'pending_review';

-- Feature flag
INSERT INTO system_settings (key, value) VALUES ('NEW_FEATURE_ENABLED', 'true');
```

### ❌ Proibido em Deploy Normal

```sql
-- NUNCA dropar coluna usada
ALTER TABLE users DROP COLUMN phone;  -- ❌ PODE QUEBRAR VERSÃO ANTERIOR

-- NUNCA renomear diretamente
ALTER TABLE users RENAME COLUMN phone TO mobile;  -- ❌ VERSÃO ANTERIOR FICA CEGA

-- NUNCA remover enum value
ALTER TYPE order_status DROP VALUE 'old_status';  -- ❌ QUEBRA DADOS EXISTENTES

-- NUNCA mudar tipo incompatível
ALTER TABLE orders ALTER COLUMN total TYPE INTEGER;  -- ❌ PERDE PRECISÃO

-- NUNCA tornar NOT NULL sem backfill
ALTER TABLE users ALTER COLUMN phone SET NOT NULL;  -- ❌ QUEBRA REGISTROS EXISTENTES

-- NUNCA apagar tabela usada
DROP TABLE old_table;  -- ❌ VERSÃO ANTERIOR PODE PRECISAR DELA
```

---

## Exemplos Completos

### Exemplo 1: Renomear Coluna (3 Deploys)

**Deploy 1 — Expand:**
```sql
-- Migration
ALTER TABLE employees ADD COLUMN full_name VARCHAR(255);
```

```typescript
// Código — escreve em ambos, lê do novo
const saveEmployee = (data) => {
    return db.query(`
        INSERT INTO employees (name, full_name, email)
        VALUES ($1, $2, $3)
    `, [data.name, data.full_name || data.name, data.email]);
};

const getEmployee = (id) => {
    return db.query(`
        SELECT id, full_name as name, email  -- usa novo nome
        FROM employees WHERE id = $1
    `, [id]);
};
```

**Deploy 2 — Migrate:**
```sql
-- Backfill (se necessário)
UPDATE employees SET full_name = name WHERE full_name IS NULL;
```

```typescript
// Código — agora só usa novo nome
const saveEmployee = (data) => {
    return db.query(`
        INSERT INTO employees (full_name, email)
        VALUES ($1, $2)
    `, [data.full_name, data.email]);
};
```

**Deploy 3 — Contract:**
```sql
-- Migration (após validação de que tudo funciona)
ALTER TABLE employees DROP COLUMN name;
```

---

### Exemplo 2: Remover Coluna (2 Deploys)

**Deploy 1 — Stop Using:**
```typescript
// Remover uso da coluna 'legacy_field' do código
// Código novo não lê nem escreve em legacy_field
```

**Deploy 2 — Drop:**
```sql
-- Após confirmar que nenhum código usa a coluna
ALTER TABLE table_name DROP COLUMN legacy_field;
```

---

### Exemplo 3: Mudar Tipo de Coluna (3 Deploys)

**Deploy 1 — Expand:**
```sql
-- Adicionar nova coluna com tipo correto
ALTER TABLE products ADD COLUMN price_decimal DECIMAL(10,2);
```

**Deploy 2 — Migrate:**
```sql
-- Migrar dados
UPDATE products SET price_decimal = CAST(price AS DECIMAL(10,2));

-- Opcional: criar trigger para manter sincronizado
```

```typescript
// Código usa nova coluna
const updatePrice = (id, price) => {
    return db.query(`
        UPDATE products SET price_decimal = $1 WHERE id = $2
    `, [price, id]);
};
```

**Deploy 3 — Contract:**
```sql
-- Dropar coluna antiga
ALTER TABLE products DROP COLUMN price;

-- Renomear se necessário
ALTER TABLE products RENAME COLUMN price_decimal TO price;
```

---

## Política de Rollback

### Se Migration Destrutiva Já Foi Aplicada

**Situação:** Deploy com migration destrutiva já rodou em produção.

**O que NÃO fazer:**
- ❌ Não reverter o schema; use migrations corretivas forward-only
- ❌ Não restaurar banco para estado anterior
- ❌ Não fazer `DROP COLUMN` em coluna populada

**O que fazer:**
1. **Rollback code-only** para versão anterior
2. **Avaliar impacto:** A versão anterior consegue funcionar com o schema atual?
3. **Se sim:** Sistema volta, investigar em staging
4. **Se não:** Preparar hotfix compatível com schema atual

### Exemplo de Recuperação

```bash
# 1. Rollback para versão anterior (code-only)
bash scripts/rollback-global.sh --force

# 2. Verificar se sistema funciona
bash scripts/smoke-critical.sh

# 3. Se smoke falhar devido a schema:
#    - A versão anterior esperava coluna 'X' que foi dropada
#    - Necessário hotfix de emergência que lida com schema atual

# 4. Desenvolver hotfix compatível
#    - Código que funciona COM ou SEM a coluna
#    - Deploy via blue-green

# 5. Após estabilizar, planejar migration correta (expand-contract)
```

---

## Checklist de Migration

Antes de criar PR com migration:

- [ ] É `ADD` de coluna/tabela/índice? ✅ Pode ir direto
- [ ] É `DROP` de coluna? ⚠️ Dividir em 2+ deploys
- [ ] É `RENAME`? ⚠️ Usar expand-contract (3 deploys)
- [ ] É mudança de tipo? ⚠️ Adicionar nova coluna + migrar
- [ ] É `NOT NULL`? ⚠️ Garantir backfill primeiro
- [ ] É remoção de enum? ❌ Incompatível com rollback, repensar

---

## Documentação Relacionada

Para detalhes completos sobre Expand-Contract:

📄 **Ver:** `docs/deploy/MIGRATIONS_EXPAND_CONTRACT.md`

Inclui:
- Templates de migration TypeScript
- Fluxograma de decisão
- Scripts de validação
- Política de reversão

---

## Scripts de Validação

### Verificar Compatibilidade

```bash
#!/bin/bash
# validate-migration.sh

MIGRATION_FILE=$1

# Verificar proibições
if grep -iE "DROP COLUMN|RENAME COLUMN|DROP TABLE|ALTER.*TYPE.*USING" "$MIGRATION_FILE"; then
    echo "⚠️  ALERTA: Possível migration destrutiva detectada"
    echo "Verifique se segue política expand-contract"
    exit 1
fi

echo "✓ Migration parece compatível com rollback"
```

### Pre-Deploy Check

```bash
# No CI/CD
bash scripts/validate-migration.sh src/migrations/$(ls -t src/migrations/*.ts | head -1)
```

---

## Resumo para Equipe

| Pergunta | Resposta |
|----------|----------|
| Posso adicionar coluna? | Sim, nullable ou com default |
| Posso remover coluna? | Não direto. 1) Código para de usar, 2) Drop depois |
| Posso renomear? | Não. Adicionar nova, migrar, depois drop antiga |
| Posso mudar tipo? | Não. Nova coluna + migrar + drop antiga |
| O que acontece se fizer errado? | Rollback code-only pode falhar. Hotfix necessário. |

---

**Última atualização:** 2026-05-28  
**Versão:** ZD2  
**Autor:** DevOps/SRE

---

**Nota:** Esta política garante que rollbacks de emergência (segundos) sejam sempre possíveis sem restaurar o banco de dados.
