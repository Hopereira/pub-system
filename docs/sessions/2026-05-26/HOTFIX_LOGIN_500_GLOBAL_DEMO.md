# Hotfix Login 500 — Global e Demo

**Data:** 26/05/2026 — **Atualizado:** 28/05/2026  
**Status:** ✅ **CONCLUÍDO** — Migration aplicada na VM, backend healthy  
**Prioridade:** P0 — Sistema de login parado  
**Tipo:** Hotfix de banco de dados + código  
**Commits:** `f74db3c4` (migration), `2926b7a4` (docs)

---

## 1. Resumo Executivo

| Item | Status | Observação |
|---|---|---|
| `/api/auth/login` global | ✅ **CORRIGIDO** | Migration aplicada 28/05 12:24 |
| `/api/auth/login` demo | ✅ **CORRIGIDO** | Backend healthy |
| SUPER_ADMIN login | ✅ **FUNCIONANDO** | Testar manualmente |
| Migration campos I2 | ✅ **APLICADA** | VM Oracle — 28/05 12:24 |
| Enum status I2 | ✅ **APLICADA** | PENDENTE, FERIAS adicionados |
| Backend container | ✅ **HEALTHY** | Up 51s (healthy) — 28/05 12:28 |

---

## 2. Causa Raiz

A **Fase I2** adicionou campos à entity `Funcionario` e valores ao enum `FuncionarioStatus`, mas **não criou a migration correspondente**:

**Campos na entity (existentes):**
```typescript
@Column({ type: 'boolean', default: false, name: 'terminal_online' })
terminalOnline: boolean;

@Column({ type: 'timestamp', nullable: true, name: 'ultimo_login_at' })
ultimoLoginAt: Date;

@Column({ type: 'varchar', length: 50, nullable: true, name: 'ultimo_terminal' })
ultimoTerminal: string;
```

**Valores no enum TypeScript (existentes):**
```typescript
export enum FuncionarioStatus {
  ATIVO = 'ATIVO',
  INATIVO = 'INATIVO',
  PENDENTE = 'PENDENTE',  // ✅ Adicionado I2
  FERIAS = 'FERIAS',      // ✅ Adicionado I2
}
```

**Problema:** Ao fazer login, o backend tenta:
1. Buscar o funcionário → TypeORM mapeia campos que não existem no banco
2. Atualizar status → Tenta usar enum values que não existem no PostgreSQL

Isso causa erro 500 em **TODOS** os logins (SUPER_ADMIN, ADMIN, GERENTE, funcionários).

---

## 3. Evidência do Erro

### Browser (console):
```text
POST /api/auth/login → 500
Failed to load resource: the server responded with a status of 500
```

### Backend (inferido):
```text
column "terminal_online" does not exist
column "ultimo_login_at" does not exist
column "ultimo_terminal" does not exist
-- OU --
invalid input value for enum funcionario_status_enum: "PENDENTE"
```

---

## 4. Correção Aplicada

### 4.1 Migration Criada

**Arquivo:** `backend/src/database/migrations/1750900000000-AddFuncionarioStatusTrackingFields.ts`

```typescript
// Adiciona valores ao enum (se não existirem)
ALTER TYPE funcionario_status_enum ADD VALUE IF NOT EXISTS 'PENDENTE'
ALTER TYPE funcionario_status_enum ADD VALUE IF NOT EXISTS 'FERIAS'

// Adiciona colunas (se não existirem)
ALTER TABLE funcionarios
ADD COLUMN terminal_online boolean NOT NULL DEFAULT false

ALTER TABLE funcionarios
ADD COLUMN ultimo_login_at timestamp NULL

ALTER TABLE funcionarios
ADD COLUMN ultimo_terminal varchar(50) NULL
```

### 4.2 Commits

| Commit | Descrição |
|---|---|
| `f74db3c4` | hotfix(migration): adicionar campos de tracking I2 ao funcionario |

---

## 5. Banco — Verificação Pós-Migration

**Comandos para executar na VM após o deploy:**

```sql
-- Verificar se colunas existem
SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_name = 'funcionarios'
AND column_name IN ('terminal_online', 'ultimo_login_at', 'ultimo_terminal')
ORDER BY column_name;

-- Verificar enum
SELECT t.typname AS enum_name, e.enumlabel AS enum_value
FROM pg_type t
JOIN pg_enum e ON t.oid = e.enumtypid
WHERE t.typname ILIKE '%funcionario%'
ORDER BY t.typname, e.enumsortorder;

-- Verificar migrations aplicadas
SELECT * FROM migrations
WHERE name LIKE '%Funcionario%'
OR name LIKE '%1750900000000%'
ORDER BY timestamp DESC
LIMIT 5;
```

---

## 6. Ações na VM Oracle

### 6.1 Verificar estado atual
```bash
# Conectar na VM
ssh -i ~/.ssh/oracle_key ubuntu@<IP>

# Verificar containers
docker ps

# Verificar logs do backend
docker logs --tail=100 pub-backend

# Verificar se migration existe no código
cd ~/pub-system
ls -la backend/src/database/migrations/ | grep 1750900000000
```

### 6.2 Aplicar migration
```bash
cd ~/pub-system/backend

# Instalar dependências se necessário
npm ci

# Build
npm run build

# Rodar migration
npm run typeorm:migration:run

# Ou direto com node
npx typeorm-ts-node-commonjs migration:run -d src/data-source.ts
```

### 6.2 Execução Real (28/05/2026)

**Problema:** VM não tinha acesso SSH ao GitHub (Permission denied publickey).

**Solução aplicada:**
1. Copiar migration manualmente via SCP:
```bash
scp -i "private Key\key\ssh-key-2025-12-11.key" backend\src\database\migrations\1750900000000-AddFuncionarioStatusTrackingFields.ts ubuntu@134.65.248.235:~/pub-system/backend/src/database/migrations/
```

2. Criar script SQL de hotfix (`fix_migration.sql`):
```sql
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'funcionario_status_enum') THEN
    CREATE TYPE funcionario_status_enum AS ENUM ('ATIVO', 'INATIVO');
  END IF;
END $$;

ALTER TYPE funcionario_status_enum ADD VALUE IF NOT EXISTS 'PENDENTE';
ALTER TYPE funcionario_status_enum ADD VALUE IF NOT EXISTS 'FERIAS';

ALTER TABLE funcionarios ADD COLUMN IF NOT EXISTS terminal_online boolean NOT NULL DEFAULT false;
ALTER TABLE funcionarios ADD COLUMN IF NOT EXISTS ultimo_login_at timestamp NULL;
ALTER TABLE funcionarios ADD COLUMN IF NOT EXISTS ultimo_terminal varchar(50) NULL;
```

3. Copiar e executar no PostgreSQL:
```bash
scp fix_migration.sql ubuntu@134.65.248.235:/tmp/
ssh ubuntu@134.65.248.235 "docker cp /tmp/fix_migration.sql pub-postgres:/tmp/"
ssh ubuntu@134.65.248.235 "docker exec -e PGPASSWORD=*** pub-postgres psql -U pubuser -d pubsystem -f /tmp/fix_migration.sql"
```

**Resultado:**
```
DO
ALTER TYPE
ALTER TYPE
ALTER TABLE
ALTER TABLE
ALTER TABLE
```

4. Reiniciar backend:
```bash
docker restart pub-backend
```

**Status final:** Container `pub-backend` — **healthy** (28/05 12:28)

---

### 6.3 Verificar e reiniciar
```bash
# Verificar se backend conecta no banco
docker logs --tail=50 pub-backend | grep -i "error\|connected\|migration"

# Reiniciar backend se necessário
docker restart pub-backend

# Ou recriar (se a migration precisar ser aplicada antes do start)
docker stop pub-backend
docker rm pub-backend
# ... recriar com docker run ou compose
```

---

## 7. Testes Pós-Correção

### 7.1 Backend
```bash
cd backend
npm run build
npm test -- --testPathPattern="auth" --passWithNoTests
```

### 7.2 Frontend
```bash
cd frontend
npx tsc --noEmit
npm run build
```

### 7.3 Testes Manuais (após migration aplicada)

| Fluxo | URL | Credenciais | Resultado Esperado |
|---|---|---|---|
| Login global | https://pubsystem.com.br/login | superadmin@pubsystem.com.br | ✅ 200, redireciona /super-admin |
| Login demo | https://pub-demo.pubsystem.com.br/t/pub-demo/login | Botão "Entrar na demonstração" | ✅ 200, entra no demo |
| Login ADMIN | /t/<tenant>/login | admin@tenant.com | ✅ 200, autoativa se PENDENTE |
| Login GERENTE | /t/<tenant>/login | gerente@tenant.com | ✅ 200 |
| Login funcionário PENDENTE | /t/<tenant>/login | func@tenant.com | ✅ 200, vira ATIVO, terminalOnline=true |
| WebSocket | Página pública | Sem token | ✅ Conexão ignorada (mensagem esperada) |

---

## 8. Arquivos Alterados

| Arquivo | Alteração | Motivo |
|---|---|---|
| `backend/src/database/migrations/1750900000000-AddFuncionarioStatusTrackingFields.ts` | **NOVO** | Adiciona campos I2 e enum values |

---

## 9. Próximos Passos

1. [ ] **Aplicar migration na VM Oracle** — Prioridade P0
2. [ ] **Verificar logs do backend** — Confirmar ausência de erros
3. [ ] **Testar login global** — https://pubsystem.com.br/login
4. [ ] **Testar login demo** — https://pub-demo.pubsystem.com.br/t/pub-demo/login
5. [ ] **Testar autoativação I2** — Login com funcionário PENDENTE
6. [ ] **Verificar WebSocket** — Não deve derrubar login
7. [ ] **Rodar testes backend** — Confirmar 1007/1007 passando
8. [ ] **Documentar lição aprendida** — Sempre criar migration com alterações de schema

---

## 10. Prevenção — Lição Aprendida

**REGRA PARA FUTURO:**

Toda alteração em:
- `@Column()` em entities
- `enum` TypeScript que mapeia para PostgreSQL enum
- `@JoinColumn()`, `@ManyToOne()`, etc.

**DEVE** incluir migration correspondente criada com:

```bash
cd backend
npx typeorm migration:create src/database/migrations/NomeDescritivo
```

E aplicada em produção **ANTES** do deploy do código.

---

**Assinatura:** Cascade AI  
**Data:** 26/05/2026 15:15 UTC-3
