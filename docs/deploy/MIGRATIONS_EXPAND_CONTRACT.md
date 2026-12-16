# Expand and Contract — Política de Migrations (ZD-GLOBAL)

**Documento:** Database Migration Strategy  
**Versão:** 1.0  
**Data:** 28/05/2026  
**Status:** 📝 Draft

---

## 1. Visão Geral

A estratégia **Expand and Contract** (Expandir e Contrair) é o padrão obrigatório para todas as migrations de banco de dados no Pub System. Esta abordagem elimina o downtime durante deploys e permite rollback sem perda de dados.

### Por que não usar migrations diretas?

| Operação Direta | Problema |
|-----------------|----------|
| `ALTER TABLE DROP COLUMN` | Quebra código antigo que ainda lê a coluna |
| `ALTER TABLE RENAME COLUMN` | Quebra código antigo que referencia nome antigo |
| `DROP TABLE` | Perda irreversível de dados |
| `ALTER TYPE ... DROP VALUE` (enum) | Quebra dados existentes que usam o valor |

### O que é Expand and Contract?

```
┌─────────────────────────────────────────────────────────────────────┐
│                        EXPAND PHASE                                  │
├─────────────────────────────────────────────────────────────────────┤
│  1. Adicionar nova coluna/tabela/enum (sem remover antigo)          │
│  2. Código novo começa a ESCREVER em ambos (dual-write)              │
│  3. Backfill de dados para nova estrutura (se necessário)           │
│  4. Código antigo continua funcionando (leitura do antigo)          │
└─────────────────────────────────────────────────────────────────────┘
                              ↓ Deploy continua
┌─────────────────────────────────────────────────────────────────────┐
│                      MIGRATION PHASE                                 │
├─────────────────────────────────────────────────────────────────────┤
│  5. Código novo passa a LER do novo (migration de leitura)           │
│  6. Código antigo ainda funciona (não foi removido ainda)           │
│  7. Verificar que tudo funciona com nova estrutura                  │
└─────────────────────────────────────────────────────────────────────┘
                              ↓ Após validação estável
┌─────────────────────────────────────────────────────────────────────┐
│                      CONTRACT PHASE                                  │
├─────────────────────────────────────────────────────────────────────┤
│  8. Remover código antigo (dual-write, leitura antiga)              │
│  9. Remover coluna/tabela antiga (cleanup)                          │
│  10. Migration final de cleanup (opcional, pode ficar para depois)   │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 2. Regras de Ouro

### 2.1 SEMPRE Expand (Adicionar)

✅ **PERMITIDO — Adicionar sem quebrar:**

```sql
-- Adicionar nova coluna (nullable ou com default)
ALTER TABLE produtos ADD COLUMN codigo_barras VARCHAR(50) NULL;
ALTER TABLE produtos ADD COLUMN ativo BOOLEAN DEFAULT true;

-- Adicionar nova tabela
CREATE TABLE novos_pedidos (...);

-- Adicionar valor a enum
ALTER TYPE cargo_enum ADD VALUE 'NOVO_CARGO';

-- Adicionar índice (não bloqueia reads, pode bloquear writes brevemente)
CREATE INDEX CONCURRENTLY idx_pedidos_data ON pedidos(data_criacao);

-- Adicionar constraint CHECK (se todos os dados atuais satisfazem)
ALTER TABLE produtos ADD CONSTRAINT chk_preco CHECK (preco >= 0);
```

### 2.2 NUNCA Contract Diretamente (Remover/Renomear)

❌ **PROIBIDO — Quebra código antigo:**

```sql
-- NUNCA dropar coluna usada por código antigo
ALTER TABLE produtos DROP COLUMN codigo;

-- NUNCA renomear coluna
ALTER TABLE produtos RENAME COLUMN preco TO valor;

-- NUNCA dropar valor de enum
ALTER TYPE status_enum DROP VALUE 'ANTIGO_STATUS';

-- NUNCA dropar tabela
DROP TABLE pedidos_antigos;

-- NUNCA alterar tipo de coluna com dados
ALTER TABLE pedidos ALTER COLUMN total TYPE INTEGER;  -- Se tinha decimais, trunca!
```

### 2.3 Ciclo Completo Obrigatório

Toda mudança destrutiva deve passar por **mínimo 3 deploys**:

1. **Deploy 1 — Expand:** Adicionar novo, código escreve em ambos
2. **Deploy 2 — Migrate:** Código lê do novo, validação
3. **Deploy 3 — Contract:** Remover antigo (cleanup)

---

## 3. Exemplos Práticos

### 3.1 Renomear Coluna (3 Deploys)

**Cenário:** Renomear `preco` → `valor` na tabela `produtos`

#### Deploy 1: Expand (Add)

```typescript
// migration/YYYYMMDDHHMMSS-add-valor-column.ts
export class AddValorColumn implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE produtos
      ADD COLUMN valor DECIMAL(10,2) NULL;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE produtos
      DROP COLUMN valor;
    `);
  }
}
```

```typescript
// produto.service.ts (dual-write)
@Injectable()
export class ProdutoService {
  async create(dto: CreateProdutoDto) {
    const produto = this.repo.create({
      preco: dto.preco,        // OLD — mantém para compatibilidade
      valor: dto.preco,        // NEW — escreve no novo também
      // ... outros campos
    });
    return this.repo.save(produto);
  }
}
```

#### Deploy 2: Migrate (Read from new)

```typescript
// produto.service.ts (migração de leitura)
@Injectable()
export class ProdutoService {
  async findOne(id: string) {
    const produto = await this.repo.findOne({ where: { id } });

    // Fallback: se valor null, usa preco (durante transição)
    return {
      ...produto,
      valor: produto.valor ?? produto.preco,  // NEW read
    };
  }
}
```

**Validação:** Rodar por 1-7 dias em produção, verificar logs de fallback.

#### Deploy 3: Contract (Remove old)

```typescript
// migration/YYYYMMDDHHMMSS-remove-preco-column.ts
export class RemovePrecoColumn implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // Verificar se todos os registros têm valor preenchido
    const nullCount = await queryRunner.query(`
      SELECT COUNT(*) FROM produtos WHERE valor IS NULL;
    `);

    if (nullCount[0].count > 0) {
      throw new Error(`Cannot drop preco: ${nullCount[0].count} rows have NULL valor`);
    }

    await queryRunner.query(`
      ALTER TABLE produtos DROP COLUMN preco;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Rollback: adicionar coluna de volta (vazia)
    await queryRunner.query(`
      ALTER TABLE produtos ADD COLUMN preco DECIMAL(10,2) NULL;
    `);
  }
}
```

```typescript
// produto.service.ts (cleanup — remove dual-write)
@Injectable()
export class ProdutoService {
  async create(dto: CreateProdutoDto) {
    const produto = this.repo.create({
      valor: dto.valor,        // NEW only
      // preco REMOVED
    });
    return this.repo.save(produto);
  }
}
```

---

### 3.2 Adicionar Valor a Enum (2 Deploys)

**Cenário:** Adicionar `SUPERVISOR` ao enum `cargo_funcionario`

#### Deploy 1: Expand

```typescript
// migration/YYYYMMDDHHMMSS-add-supervisor-enum.ts
export class AddSupervisorEnum implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // TypeORM não suporta ADD VALUE diretamente, usar query raw
    await queryRunner.query(`
      ALTER TYPE cargo_funcionario ADD VALUE 'SUPERVISOR';
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Remover valor de enum é complexo — criar novo enum e migrar
    // (pular se não for crítico)
    throw new Error('Rollback requires manual intervention');
  }
}
```

✅ **Pronto!** Enum adicionado é backward-compatible. Código antigo não usa o novo valor.

---

### 3.3 Remover Tabela (3 Deploys)

**Cenário:** `pedidos_v1` → `pedidos_v2` (nova estrutura)

#### Deploy 1: Expand

```typescript
// Criar nova tabela
// Código escreve em AMBAS as tabelas (dual-write)
```

#### Deploy 2: Migrate

```typescript
// Código passa a LER apenas de pedidos_v2
// Manter escrita em ambas para rollback rápido
```

#### Deploy 3: Contract

```typescript
// Parar de escrever em pedidos_v1
// Dropar tabela após backup
```

---

## 4. Template de Migration Expand-And-Contract

```typescript
// backend/src/database/migrations/TEMPLATE-expand-contract.ts

import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Template: Expand and Contract Migration
 * 
 * Fase: EXPAND (Deploy 1)
 * Descrição: Adicionar nova coluna/estrutura
 * 
 * Rollback: Seguro (apenas remove a coluna nova, nenhum dado perdido)
 */
export class TemplateExpandPhase implements MigrationInterface {
  name = 'TemplateExpandYYYYMMDDHHMMSS';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Adicionar nova coluna (nullable ou com default)
    await queryRunner.query(`
      ALTER TABLE tabela_exemplo
      ADD COLUMN nova_coluna VARCHAR(255) NULL;
    `);

    // 2. Opcional: backfill dados da coluna antiga
    await queryRunner.query(`
      UPDATE tabela_exemplo
      SET nova_coluna = coluna_antiga::TEXT
      WHERE nova_coluna IS NULL;
    `);

    // 3. Opcional: adicionar índice na nova coluna
    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY idx_tabela_exemplo_nova_coluna
      ON tabela_exemplo(nova_coluna);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Rollback seguro: apenas remove a nova coluna
    // Dados na coluna antiga permanecem intactos
    await queryRunner.query(`
      ALTER TABLE tabela_exemplo
      DROP COLUMN nova_coluna;
    `);
  }
}
```

---

## 5. Checklist de Migration

### Antes de Criar Migration

- [ ] Identificar se é ADD (safe) ou DROP/RENAME (requer 3 deploys)
- [ ] Se DROP/RENAME: criar plano de 3 deploys com datas
- [ ] Verificar se há código antigo que usa a estrutura
- [ ] Documentar no CHANGELOG.md

### Criando Migration Expand

- [ ] Migration adiciona nova estrutura (não remove antiga)
- [ ] Nova estrutura é nullable ou tem default
- [ ] Código novo faz dual-write (old + new)
- [ ] Testes passam com dual-write
- [ ] Migration corretiva forward-only revisada e exercitada em ambiente sintético

### Deploy Expand

- [ ] Smoke test passou na porta 3001 (candidato)
- [ ] Health check ready OK
- [ ] Logs não mostram erros de dual-write

### Migrate (Deploy seguinte)

- [ ] Código lê do novo
- [ ] Fallback implementado (se novo null, usa antigo)
- [ ] Feature flag para rollback rápido (opcional)
- [ ] Métricas/logs para monitorar uso do fallback

### Contract (Deploy final)

- [ ] Zero usos do fallback por 24-48h
- [ ] Todos os registros têm novo campo preenchido
- [ ] Backup realizado antes de drop
- [ ] Migration de contract testada em staging

---

## 6. Política de Emergência (Break Glass)

Se uma migration EXPAND causar problema grave em produção:

```bash
# 1. Rollback — promover cor anterior (não restaura banco, não faz git checkout)
./scripts/rollback-global.sh

# 2. Código antigo volta a rodar (ainda escreve/lê do schema antigo)
# 3. Nova coluna fica populada com dados, mas não é usada
# 4. Corrigir código e fazer novo deploy quando pronto via CI
```

⚠️ **Importante:** Migrations são forward-only. Para corrigir uma falha, mantenha a estrutura compatível e aplique uma migration corretiva revisada; recuperação de dados segue o plano de backup aprovado.

---

## 7. Validação no CI

```yaml
# .github/workflows/ci.yml (excerpt)

- name: Validate Migrations
  run: |
    # 1. Rodar migrations em banco limpo
    npm run migration:run

    # 2. Verificar se não há migrations destrutivas diretas
    npm run migration:check:destructive
    # ^ Script que detecta: DROP COLUMN, DROP TABLE, RENAME sem expand

    # 3. Verificar se todas as migrations têm rollback
    npm run migration:check:rollback
```

---

## 8. Exemplos Reais do Pub System

### 8.1 Fase I2 — Funcionários

| Migration | Tipo | Fase | Status |
|-----------|------|------|--------|
| Add `cargo` enum | Expand | Deploy I1 | ✅ Completo |
| Add `usuarioId` | Expand | Deploy I1 | ✅ Completo |
| Add `autoAtivado` | Expand | Deploy I2 | ✅ Completo |
| Remove `codigo_antigo` | Contract | Deploy I3 | ⏳ Pendente |

### 8.2 Fase P1 — Cardápio Digital

| Migration | Tipo | Fase | Status |
|-----------|------|------|--------|
| Add `produto.categoriaNovaId` | Expand | Deploy P1 | ✅ Completo |
| Migrate leitura | Migrate | Deploy P1.1 | ✅ Completo |
| Drop `produto.categoriaId` | Contract | Deploy P1.2 | ⏳ Pendente |

---

## 9. Anti-Patterns Detectados

### ❌ NUNCA Faça Isso

```sql
-- NUNCA num único deploy:
-- 1. Migration renomeia coluna
-- 2. Código novo usa novo nome
-- 3. Código antigo quebra ao tentar usar nome antigo

-- Isso causa downtime pois old containers crasham antes de new subir
```

### ✅ SEMPRE Faça Isso

```sql
-- SEMPRE em deploys separados:
-- Deploy 1: ADD nova_coluna (nullable)
-- Deploy 2: Código novo usa nova_coluna, old ainda funciona
-- Deploy 3: Contract old_coluna (após validação)
```

---

## 10. Referências

- [Migration Guide](https://typeorm.io/migrations) — TypeORM
- [Zero-Downtime Deploy](https://martinfowler.com/bliki/BlueGreenDeployment.html) — Martin Fowler
- [Expand/Contract Pattern](https://martinfowler.com/bliki/ParallelChange.html) — Martin Fowler
- [Database Migrations](https://flywaydb.org/documentation/concepts/migrations.html) — Flyway

---

**Data de criação:** 28/05/2026  
**Última atualização:** 28/05/2026  
**Responsável:** DBA / SRE / Arquitetura
