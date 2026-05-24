> ⚠️ **Documento histórico — arquivado em 2026-05-24.**  
> Migration `1748000000000-NormalizeCozinhaToCozinheiro` já executada em produção. Preservado para rastreabilidade.

# Plano de Migration: COZINHA → COZINHEIRO

**Data:** 2026-05-09  
**Fase atual:** 4 — Compatibilidade (normalização no código)  
**Fase futura:** 5 — Migration no banco

---

## Estado Atual do Banco

```sql
-- Verificar distribuição atual
SELECT cargo, COUNT(*) as total
FROM funcionarios
WHERE cargo IN ('COZINHA', 'COZINHEIRO')
GROUP BY cargo;
```

O enum PostgreSQL `funcionarios_cargo_enum` possui ambos os valores desde a migration `1707660000000-AddMissingCargoEnumValues`.

---

## Fase 4 — Normalização no Código (CONCLUÍDA)

Sem alterar o banco. O código normaliza COZINHA → COZINHEIRO:

### Backend
- `normalizeCargo()` em `cargo.enum.ts`
- Aplicado em `auth.service.ts` (JWT de login)
- Aplicado em `refresh-token.service.ts` (JWT de refresh)

### Frontend
- `normalizeCargo()` em `types/auth.ts`
- `hasRole()` normaliza antes de comparar
- `isPreparoRole()` cobre ambos

**Resultado:** Usuários com `cargo=COZINHA` no banco recebem JWT com `cargo=COZINHEIRO`. Sistema funciona uniformemente.

---

## Fase 5 — Migration no Banco (FUTURA — NÃO APLICAR AGORA)

### Arquivo

`backend/src/database/migrations/1748000000000-NormalizeCozinhaToCozinheiro.ts`

### SQL

```sql
-- Validação pré-execução (deve retornar algum valor)
SELECT COUNT(*), cargo
FROM funcionarios
WHERE cargo IN ('COZINHA', 'COZINHEIRO')
GROUP BY cargo;

-- Execução (idempotente)
UPDATE funcionarios
SET cargo = 'COZINHEIRO'
WHERE cargo = 'COZINHA';

-- Validação pós-execução (deve retornar 0)
SELECT COUNT(*) FROM funcionarios WHERE cargo = 'COZINHA';
```

### Pré-requisitos

- [ ] Fase 4 validada em produção por ≥ 7 dias sem incidentes
- [ ] Backup do banco realizado imediatamente antes
- [ ] Testado em staging com dados reais
- [ ] Rollback plan confirmado

### Checklist de Execução

- [ ] `SELECT COUNT(*) FROM funcionarios WHERE cargo = 'COZINHA'` — registra o número
- [ ] Backup: `docker exec pub-postgres pg_dump -U pubuser pubsystem > backup-pre-fase5.sql`
- [ ] Aplicar: `npm run migration:run` (com env de produção)
- [ ] Verificar: `SELECT COUNT(*) FROM funcionarios WHERE cargo = 'COZINHA'` — deve ser 0
- [ ] Verificar: login de um usuário antigo com COZINHA funciona (agora como COZINHEIRO)

### Limpeza Pós-Fase 5 (código)

Após a migration, os seguintes itens podem ser removidos:

| Item | Arquivo | Ação |
|------|---------|------|
| `Cargo.COZINHA` do enum | `cargo.enum.ts` | Remover |
| `normalizeCargo()` backend | `cargo.enum.ts` | Remover |
| `normalizeCargo()` frontend | `auth.ts` | Remover |
| `'COZINHA'` em `hasRole` | `auth.ts` | Simplificar |
| `'COZINHA'` em `isPreparoRole` | `auth.ts` | Remover |
| `'COZINHA'` em `UserRole` | `auth.ts` | Remover |
| `'COZINHA'` em `CargoType` | `funcionario.ts` | Remover |
| `'COZINHA'` em `getCargosDisponiveis` | `funcionario.ts` | Remover |
| `'COZINHA'` em `CARGO_LABELS` | `funcionario.ts` | Remover |
| `'COZINHA'` em `CARGOS_DISPONIVEIS` | `FuncionarioFormDialog.tsx` | Remover |
| `Cargo.COZINHA` dos `@Roles()` duplicados | controllers | Simplificar |
| `Cargo.COZINHA` de `ROLES_OPERACIONAIS`, `ROLES_PREPARO` | `cargo.enum.ts` | Remover |

---

## Rollback

### Fase 4 (código)

Reverter commits de `2026-05-09` com tag `feat(roles): fase-4-cozinha-compat`.

### Fase 5 (banco)

```sql
-- Down migration (automático via TypeORM)
-- ⚠️  Não recomendado — use apenas em emergência
UPDATE funcionarios
SET cargo = 'COZINHA'
WHERE cargo = 'COZINHEIRO';
```

---

**Criado em:** 2026-05-09  
**Referência:** `docs/auditoria-roles-cozinha.md`
