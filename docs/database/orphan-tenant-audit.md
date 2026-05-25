# Auditoria de Registros Órfãos — tenant_id IS NULL

**Fase:** 13 — Hardening Go-to-Market  
**Data:** 2026-05-23  
**Objetivo:** Identificar e tratar registros sem `tenant_id` nas tabelas tenant-aware antes de escalar para novos clientes.

---

## Por que isso importa

Registros com `tenant_id IS NULL` violam o isolamento multi-tenant. Podem ser:

- **Dados de seed/desenvolvimento** que escaparam para produção
- **Bugs de criação** onde o contexto de tenant não foi propagado corretamente
- **Registros do Seeder automático** que não recebem tenant (esperado)
- **Registros super-admin** que são intencionalmente globais (Tenant, SuperAdmin, SupportTicket)

---

## Tabelas tenant-aware a auditar

As seguintes tabelas herdam de `TenantAwareEntity` e possuem coluna `tenant_id`:

```
ambientes, mesas, funcionarios, clientes, produtos,
comandas, pedidos, itens_pedido, retirada_itens,
eventos, paginas_evento, pontos_entrega, comanda_agregados,
caixas_abertura, movimentacoes_caixa, avaliacoes,
turno_funcionario, categorias_produto, cardapios,
alertas_super_admin
```

---

## Queries de Diagnóstico

Execute no banco de produção via `psql` ou PgAdmin:

```sql
-- ============================================================
-- 1. RESUMO: contagem de órfãos por tabela
-- ============================================================
SELECT
  'ambientes'           AS tabela, COUNT(*) AS orfaos FROM ambientes           WHERE tenant_id IS NULL
UNION ALL SELECT 'mesas',              COUNT(*) FROM mesas              WHERE tenant_id IS NULL
UNION ALL SELECT 'funcionarios',       COUNT(*) FROM funcionarios       WHERE tenant_id IS NULL
UNION ALL SELECT 'clientes',           COUNT(*) FROM clientes           WHERE tenant_id IS NULL
UNION ALL SELECT 'produtos',           COUNT(*) FROM produtos           WHERE tenant_id IS NULL
UNION ALL SELECT 'comandas',           COUNT(*) FROM comandas           WHERE tenant_id IS NULL
UNION ALL SELECT 'pedidos',            COUNT(*) FROM pedidos            WHERE tenant_id IS NULL
UNION ALL SELECT 'itens_pedido',       COUNT(*) FROM itens_pedido       WHERE tenant_id IS NULL
UNION ALL SELECT 'eventos',            COUNT(*) FROM eventos            WHERE tenant_id IS NULL
UNION ALL SELECT 'paginas_evento',     COUNT(*) FROM paginas_evento     WHERE tenant_id IS NULL
UNION ALL SELECT 'pontos_entrega',     COUNT(*) FROM pontos_entrega     WHERE tenant_id IS NULL
UNION ALL SELECT 'caixas_abertura',    COUNT(*) FROM caixas_abertura    WHERE tenant_id IS NULL
UNION ALL SELECT 'movimentacoes_caixa',COUNT(*) FROM movimentacoes_caixa WHERE tenant_id IS NULL
UNION ALL SELECT 'turno_funcionario',  COUNT(*) FROM turno_funcionario  WHERE tenant_id IS NULL
ORDER BY orfaos DESC;
```

```sql
-- ============================================================
-- 2. DETALHE: comandas órfãs (maior risco operacional)
-- ============================================================
SELECT
  c.id,
  c.status,
  c."criadoEm",
  m.numero AS mesa_numero,
  cl.nome  AS cliente_nome
FROM comandas c
LEFT JOIN mesas   m  ON m.id = c."mesaId"
LEFT JOIN clientes cl ON cl.id = c."clienteId"
WHERE c.tenant_id IS NULL
ORDER BY c."criadoEm" DESC
LIMIT 50;
```

```sql
-- ============================================================
-- 3. DETALHE: pedidos órfãos
-- ============================================================
SELECT
  p.id,
  p.status,
  p."criadoPorTipo",
  p.data,
  c.id AS comanda_id
FROM pedidos p
LEFT JOIN comandas c ON c.id = p."comandaId"
WHERE p.tenant_id IS NULL
ORDER BY p.data DESC
LIMIT 50;
```

```sql
-- ============================================================
-- 4. DETALHE: funcionários sem tenant (atenção: SUPER_ADMIN são globais)
-- ============================================================
SELECT id, email, cargo, "criadoEm"
FROM funcionarios
WHERE tenant_id IS NULL
ORDER BY "criadoEm" DESC;
```

```sql
-- ============================================================
-- 5. Verificar se existem tenants ativos na base
-- ============================================================
SELECT id, slug, status, "criadoEm"
FROM tenants
ORDER BY "criadoEm" DESC
LIMIT 20;
```

---

## Interpretação dos Resultados

| Cenário | Ação |
|---------|------|
| `funcionarios` com `tenant_id IS NULL` e cargo `SUPER_ADMIN` | ✅ **Esperado** — super admins são globais |
| `funcionarios` com `tenant_id IS NULL` e cargo operacional | ⚠️ **Investigar** — pode ser seed de dev |
| `comandas` / `pedidos` com `tenant_id IS NULL` | ⚠️ **Investigar** — dados sem tenant não são isolados |
| Tabelas de suporte com NULL | ✅ **Geralmente OK** — tickets globais |
| Contagem zero em todas as tabelas | ✅ **OK** |

---

## Ação Corretiva

### Opção A — Atribuir ao tenant correto (se identificável)
```sql
-- Exemplo: atribuir pedidos órfãos à comanda pai (se a comanda tem tenant)
UPDATE pedidos p
SET tenant_id = c.tenant_id
FROM comandas c
WHERE p."comandaId" = c.id
  AND p.tenant_id IS NULL
  AND c.tenant_id IS NOT NULL;
```

### Opção B — Deletar dados órfãos de desenvolvimento
```sql
-- ⚠️ ATENÇÃO: só executar se confirmado que são dados de dev/seed
-- Fazer backup antes: pg_dump pub_system_db > backup_pre_cleanup.dump

BEGIN;

DELETE FROM itens_pedido   WHERE tenant_id IS NULL;
DELETE FROM pedidos        WHERE tenant_id IS NULL;
DELETE FROM comandas       WHERE tenant_id IS NULL;
DELETE FROM mesas          WHERE tenant_id IS NULL;
DELETE FROM produtos       WHERE tenant_id IS NULL;
DELETE FROM ambientes      WHERE tenant_id IS NULL;
DELETE FROM clientes       WHERE tenant_id IS NULL
  AND id NOT IN (SELECT "clienteId" FROM comandas WHERE "clienteId" IS NOT NULL);

-- Verificar antes de confirmar:
SELECT 'itens_pedido', COUNT(*) FROM itens_pedido WHERE tenant_id IS NULL
UNION ALL SELECT 'pedidos', COUNT(*) FROM pedidos WHERE tenant_id IS NULL
UNION ALL SELECT 'comandas', COUNT(*) FROM comandas WHERE tenant_id IS NULL;

-- Se OK: COMMIT; Se não: ROLLBACK;
COMMIT;
```

---

## Prevenção

O backend possui `TenantAwareEntity` que define `tenant_id` como coluna. As seguintes proteções já estão em vigor:

1. **`TenantRlsMiddleware`** — seta `app.current_tenant_id` em cada requisição HTTP (quando `RLS_ENABLED=true`)
2. **`TenantRlsSubscriber`** — propaga tenant antes de INSERT/UPDATE/DELETE via TypeORM
3. **`BaseTenantGateway`** — extrai `tenantId` do JWT no WebSocket
4. **`TenantContextService`** — fornece tenant atual para serviços REQUEST-scoped

### Proteção adicional recomendada (NOT NULL constraint)

Após confirmar que nenhuma tabela tem órfãos legítimos, considerar:

```sql
-- Aplicar via migration (não executar manualmente em produção)
ALTER TABLE comandas ALTER COLUMN tenant_id SET NOT NULL;
ALTER TABLE pedidos  ALTER COLUMN tenant_id SET NOT NULL;
ALTER TABLE mesas    ALTER COLUMN tenant_id SET NOT NULL;
-- (etc. para cada tabela operacional)
```

> **Nota:** Esta constraint deve ser adicionada via TypeORM migration, não diretamente. Abrir issue para Fase 14.
>
> ⚠️ **Exceção — `clientes`:** Ver seção abaixo.

---

## Decisão G4-A — `clientes.tenant_id` permanece nullable

A Fase G4-A (2026-05-24) avaliou a possibilidade de aplicar `NOT NULL` em `clientes.tenant_id`.

**Resultado: bloqueado.**

Motivos:
- Clientes são tratados como entidades **globais por CPF** no design atual.
- `POST /clientes` e `POST /clientes/rapido` são `@Public()` e usam `savePublic()` — criam sem tenant.
- `ClienteRepository` possui `createPublic`, `savePublic` e `findByCpfPublic` por design intencional.
- `TenantAwareEntity.tenantId` é `nullable: true` — NOT NULL no banco quebraria o ORM.
- Aplicar `NOT NULL` quebraria produção imediatamente.

**Decisão provisória:**
- `clientes.tenant_id` permanece nullable.
- **Não criar migration `NOT NULL` para `clientes`** sem decisão arquitetural explícita.
- Futuras constraints `NOT NULL` devem priorizar tabelas operacionais: `comandas`, `pedidos`, `mesas`, `produtos`, `ambientes`.

**Pendência arquitetural:**
- Decidir entre: clientes globais por CPF (status quo), tenant-scoped, ou modelo com tabela de vínculo `cliente_tenants`.
- Decisão registrada em: `docs/architecture/adr/ADR-CLIENTES-GLOBAIS-VS-TENANT-SCOPED.md`

---

## Estado atual das constraints NOT NULL (pós-H1 — 2026-05-24)

| Tabela | `tenant_id NOT NULL` no banco | Entidade TypeORM alinhada | Observação |
|---|---|---|---|
| `clientes` | ❌ nullable | `nullable: true` | Design global por CPF — ver ADR |
| `comandas` | ✅ **NOT NULL** | ✅ `nullable: false` (override H2) | Alinhado — 959 testes passando |
| `pedidos` | ✅ **NOT NULL** | ✅ `nullable: false` (override H2) | Alinhado — 959 testes passando |
| `mesas` | ✅ **NOT NULL** | ✅ `nullable: false` (override H4) | Alinhado — 968 testes passando |
| `produtos` | ✅ **NOT NULL** | ✅ `nullable: false` (override H4) | Alinhado — 968 testes passando |
| `ambientes` | ✅ **NOT NULL** | ✅ `nullable: false` (override H4) | Alinhado — 968 testes passando |

---

## Histórico de Execuções

| Data | Executor | Resultado | Ação tomada |
|------|----------|-----------|-------------|
| 2026-05-23 | Pendente | — | — |
| 2026-05-24 | Fase E (auditoria CI) | Não executado em produção — acesso remoto não disponível. Queries documentadas e checklist operacional disponível abaixo. | Ver checklist abaixo |
| 2026-05-24 | **Fase G1** | **10 clientes com tenant_id IS NULL** — auditados com somente leitura. Ver relatório completo em `docs/sessions/2026-05-24/RELATORIO_SESSAO_FASE_G1_TENANT_ORPHANS_AUDIT.md` | Fase G2 pendente |
| 2026-05-24 | **Fase G2** | **9 clientes corrigidos** via UPDATE transacional. Restou 1 órfão (`ce8fa5b3`) sem relações. Ver `docs/sessions/2026-05-24/RELATORIO_SESSAO_FASE_G2_TENANT_ORPHANS_FIX.md` | Fase G3 pendente |
| 2026-05-24 | **Fase G3** | **1 cliente removido** (`ce8fa5b3`, 0 relações). **`clientes WHERE tenant_id IS NULL = 0`**. Ver `docs/sessions/2026-05-24/RELATORIO_SESSAO_FASE_G3_TENANT_ORPHAN_FINAL_CLEANUP.md` | ✅ **Ciclo G concluído** |
| 2026-05-24 | **Fase G4-A** | ⛔ **NOT NULL bloqueado** — design atual é "clientes globais por CPF"; `@Public()` cria sem tenant; `nullable: true` na entidade TypeORM. Ver `docs/sessions/2026-05-24/RELATORIO_SESSAO_FASE_G4A_AUDITORIA_PRE_NOT_NULL.md` | Decisão de design necessária antes de G4-B |
| 2026-05-24 | **Fase H1** | ✅ **`comandas.tenant_id` e `pedidos.tenant_id` já são `NOT NULL`** no banco. Zero órfãos. Fluxos corretos. Ver `docs/sessions/2026-05-24/RELATORIO_SESSAO_FASE_H1_OPERACIONAL_NOT_NULL_AUDIT.md` | H2: alinhar entidade TypeORM + testes + próxima onda |
| 2026-05-24 | **Fase H2** | ✅ **Override `nullable: false` em `Comanda` e `Pedido`**. 8 testes novos. 959/959 passando. tsc 0 erros. Ver `docs/sessions/2026-05-24/RELATORIO_SESSAO_FASE_H2_TYPEORM_TENANT_NOT_NULL_ALIGNMENT.md` | H3: auditar mesas/produtos/ambientes |
| 2026-05-24 | **Fase H3** | ✅ **`mesas`, `produtos` e `ambientes` já são `NOT NULL`** no banco. Zero órfãos. Fluxos seguros. TypeORM mismatch em 3 entidades. Ver `docs/sessions/2026-05-24/RELATORIO_SESSAO_FASE_H3_MESAS_PRODUTOS_AMBIENTES_NOT_NULL_AUDIT.md` | H4-A/B/C: alinhar TypeORM + testes |
| 2026-05-24 | **Fase H4** | ✅ **Override `nullable: false` em `Ambiente`, `Mesa` e `Produto`**. 9 testes novos. 968/968 passando. tsc 0 erros. Ver `docs/sessions/2026-05-24/RELATORIO_SESSAO_FASE_H4_TYPEORM_AMBIENTES_MESAS_PRODUTOS.md` | H5: auditar itens_pedido, avaliacoes, caixas |
| 2026-05-24 | **Fase H5** | ✅ **7 tabelas** (`itens_pedido`, `avaliacoes`, `aberturas_caixa`, `fechamentos_caixa`, `movimentacoes_caixa`, `sangrias`, `retiradas_itens`) já são `NOT NULL`. Zero órfãos. TypeORM mismatch em todas. Ver `docs/sessions/2026-05-24/RELATORIO_SESSAO_FASE_H5_ITENS_AVALIACOES_CAIXA_NOT_NULL_AUDIT.md` | H6: override TypeORM + testes + auditar findAll avaliações |
| 2026-05-24 | **Fase H6** | ✅ **Override `nullable: false` em todas as 7 entidades** H5. `AvaliacaoService.findAll()` e `getEstatisticas()` confirmados seguros via `BaseTenantRepository.createQueryBuilder`. 14 testes novos. 982/982 passando. tsc 0 erros. Ver `docs/sessions/2026-05-24/RELATORIO_SESSAO_FASE_H6_ITENS_AVALIACOES_CAIXA_TYPEORM.md` | H7: auditar eventos, páginas_evento, pontos_entrega, categorias |
| 2026-05-24 | **Fase H7** | ✅ **Override `nullable: false` em 5 entidades** (`Evento`, `PaginaEvento`, `PontoEntrega`, `TurnoFuncionario`, `Empresa`). Rotas públicas auditadas: filtro tenantId confirmado. `Funcionario` — exceção documentada (SUPER_ADMIN nullable por design). 18 testes novos + spec criado para PaginaEvento. 1000/1000 passando. tsc 0 erros. Ver `docs/sessions/2026-05-24/RELATORIO_SESSAO_FASE_H7_EVENTO_PAGINAEVENTO_PONTOENTREGA_TYPEORM.md` | H8: auditar tabelas restantes (funcionarios, medalhas, comanda_agregados, etc.) |
| 2026-05-24 | **Fase H8** | ✅ **Fechamento da Onda H.** Override em `Medalha`, `MedalhaGarcom`, `ComandaAgregado`. 35 tabelas com `tenant_id` mapeadas. 20 entidades de negócio alinhadas. 2 exceções design. 13 tabelas infra. Zero órfãos. 4 testes H8 em FuncionarioService. 1004/1004. tsc 0 erros. Ver `docs/sessions/2026-05-24/RELATORIO_SESSAO_FASE_H8_FECHAMENTO_TENANT_ID_OPERACIONAL.md` | ✅ **Onda H concluída** |
| 2026-05-25 | **Fase I1** | ✅ **Correções operacionais pós-H8.** (1) `PedidoAnalyticsService` → `Scope.REQUEST` (analytics zerado por scope mismatch). (2) ADMIN/GERENTE isentos de turno na Área do Caixa. (3) `aberturas_caixa.turno_funcionario_id` → nullable + fluxo sem turno para ADMIN/GERENTE. 2 turnos ADMIN encerrados no banco. 1004/1004. tsc 0 erros. Ver `docs/sessions/2026-05-25/RELATORIO_SESSAO_FASE_I1_CORRECOES_OPERACIONAIS.md` | ✅ **Concluído** |

---

## Achados Fase G1 (2026-05-24) — Produção

### Schema real da tabela `clientes`

Colunas: `tenant_id`, `id`, `cpf`, `nome`, `email`, `celular`, `ambiente_id`, `ponto_entrega_id`

> **Não possui** `created_at`, `updated_at`, `deleted_at`.  
> FK reversa: `comandas.clienteId` e `avaliacoes.clienteId`.

### Resultado por tabela (F1 + G1)

| Tabela | Órfãos `tenant_id IS NULL` |
|---|---|
| `clientes` | **10** |
| `pedidos` | 0 |
| `comandas` | 0 |
| `produtos` | 0 |
| `mesas` | 0 |
| `ambientes` | 0 |
| `funcionarios` (não SUPER_ADMIN) | 0 |

### Classificação dos 10 clientes órfãos

| Cliente ID | Classificação | Tenant inferível | Ação G2 |
|---|---|---|---|
| `1d7612d2` | `ORFAO_COM_TENANT_INFERIVEL` | `6fa1447d` | `VINCULAR_TENANT` |
| `3919b1c0` | `ORFAO_COM_TENANT_INFERIVEL` | `6fa1447d` | `VINCULAR_TENANT` |
| `5ae3e141` | `ORFAO_COM_TENANT_INFERIVEL` | `6fa1447d` | `VINCULAR_TENANT` |
| `89e5cb23` | `ORFAO_COM_TENANT_INFERIVEL` | `6fa1447d` | `VINCULAR_TENANT` |
| `b1dba138` | `ORFAO_COM_TENANT_INFERIVEL` | `6fa1447d` | `VINCULAR_TENANT` |
| `c4e19e51` | `POSSIVEL_TESTE` | `6fa1447d` | `VINCULAR_TENANT` + `INVESTIGAR_MANUALMENTE` |
| `d6031381` | `ORFAO_COM_TENANT_INFERIVEL` | `6fa1447d` | `VINCULAR_TENANT` |
| `b6459af4` | `ORFAO_COM_TENANT_INFERIVEL` | `0740be44` | `VINCULAR_TENANT` |
| `ca557a32` | `ORFAO_COM_TENANT_INFERIVEL` | `0740be44` | `VINCULAR_TENANT` |
| `ce8fa5b3` | `ORFAO_SEM_RELACAO` | nenhum | `SOFT_DELETE` ou `ANONIMIZAR` |

> Todos os IDs acima são prefixos dos UUIDs completos — ver relatório G1 para IDs completos.

---

## Checklist operacional — executar na próxima janela de manutenção

Estas queries devem ser executadas pelo operador com acesso à VM Oracle:

```bash
# Conectar ao banco de produção
docker exec -it pub-postgres psql -U postgres -d pub_system_db
```

```sql
-- Checklist mínimo Fase E
SELECT 'pedidos'               AS tabela, COUNT(*) AS orfaos FROM pedidos               WHERE tenant_id IS NULL
UNION ALL SELECT 'comandas',              COUNT(*) FROM comandas              WHERE tenant_id IS NULL
UNION ALL SELECT 'produtos',              COUNT(*) FROM produtos              WHERE tenant_id IS NULL
UNION ALL SELECT 'mesas',                 COUNT(*) FROM mesas                 WHERE tenant_id IS NULL
UNION ALL SELECT 'ambientes',             COUNT(*) FROM ambientes             WHERE tenant_id IS NULL
UNION ALL SELECT 'clientes',              COUNT(*) FROM clientes              WHERE tenant_id IS NULL
UNION ALL SELECT 'itens_pedido',          COUNT(*) FROM itens_pedido          WHERE tenant_id IS NULL
UNION ALL SELECT 'avaliacoes',            COUNT(*) FROM avaliacoes            WHERE tenant_id IS NULL
UNION ALL SELECT 'pontos_entrega',        COUNT(*) FROM pontos_entrega        WHERE tenant_id IS NULL
UNION ALL SELECT 'caixas_abertura',       COUNT(*) FROM caixas_abertura       WHERE tenant_id IS NULL
UNION ALL SELECT 'movimentacoes_caixa',   COUNT(*) FROM movimentacoes_caixa   WHERE tenant_id IS NULL
UNION ALL SELECT 'func_nao_superadmin',   COUNT(*) FROM funcionarios          WHERE tenant_id IS NULL AND cargo <> 'SUPER_ADMIN'
ORDER BY orfaos DESC;
```

Resultado esperado: **0 em todas as linhas** (exceto funcionarios cargo SUPER_ADMIN — globais por design).

Registrar resultado na tabela de histórico acima.

