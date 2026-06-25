# Sprint 2.5 — Jornada Operacional E2E com Papéis Reais

**Data:** 2026-06-21  
**Classificação:** DOCUMENTAÇÃO + VALIDAÇÃO  
**Arquivo de teste:** `backend/test/jornada-operacional-papeis-reais.e2e-spec.ts`  
**Resultado final:** ✅ **30/30 testes passando**

---

## Objetivo da Sprint

Implementar e validar uma suite E2E que cobrisse o **fluxo operacional completo de um estabelecimento** usando **tokens JWT reais por papel** (GARCOM, COZINHEIRO, CAIXA, ADMIN, GERENTE), eliminando o falso positivo existente no teste `fluxo-financeiro.e2e-spec.ts`.

---

## Problema Original

O teste `fluxo-financeiro.e2e-spec.ts` utilizava um **token ADMIN único** para executar todas as ações operacionais — incluindo criação de pedidos (papel GARCOM), atualização de status de itens (papel COZINHEIRO) e abertura/fechamento de caixa (papel CAIXA).

Esse padrão:
- Não validava os guards `RolesGuard` e `EmployeeSessionGuard`
- Produzia **falsos positivos**: testes passavam mesmo que a autorização por papel estivesse incorreta
- Não exercia o `x-tenant-id` header no fluxo de autenticação de funcionários operacionais

---

## Correção Feita

Criação do arquivo `jornada-operacional-papeis-reais.e2e-spec.ts` com:

- **Tenant isolado** (`slug: 'jornada-operacional-e2e'`, plano PRO) criado e destruído por execução
- **5 funcionários distintos** (ADMIN, GERENTE, GARCOM, COZINHEIRO, CAIXA) com tokens próprios
- **Fluxo sequencial real** com dependências entre fases (ID de turno → ID de caixa → ID de comanda → ID de item)
- **Casos negativos de RBAC** validando 403 para ações fora do papel
- **Isolamento multi-tenant** com GARCOM de tenant externo tentando acessar comanda

---

## Ambiente Local Utilizado

```
DB_HOST=127.0.0.1
DB_PORT=5433          ← container pub_system_db_5433 (porta 5432 ocupada por PostgreSQL nativo Windows)
REDIS_HOST=localhost
REDIS_PORT=6380       ← container pub_system_redis (mapeado externamente em 6380)
NODE_ENV=development
FRONTEND_URL=http://localhost:3001
```

> **Nota:** A porta 5432 estava ocupada por uma instância nativa do PostgreSQL 17 instalada no Windows (PID 7528, serviço `postgresql-x64-17`). O container Docker foi recriado com mapeamento externo em 5433.

**Arquivo de configuração:** `backend/.env`  
**Schema:** criado via `typeorm schema:sync` + `ts-node src/run-migrations.ts` no banco novo.

---

## Rotas Validadas

| Método | Rota | Papel | Fase |
|--------|------|-------|------|
| `POST` | `/turnos/check-in` | CAIXA / GARCOM / COZINHEIRO | FASE 1, 10 |
| `POST` | `/turnos/check-out` | CAIXA / GARCOM / COZINHEIRO | FASE 10 |
| `POST` | `/caixa/abertura` | CAIXA | FASE 1 |
| `POST` | `/caixa/fechamento` | CAIXA | FASE 6 |
| `GET` | `/caixa/:id/resumo` | CAIXA | FASE 5, 6 |
| `GET` | `/caixa/analytics/resumo` | ADMIN / GERENTE | FASE 7 |
| `POST` | `/comandas` | público (x-tenant-id) | FASE 2 |
| `GET` | `/comandas/:id` | GARCOM | FASE 2 |
| `PATCH` | `/comandas/:id/fechar` | CAIXA | FASE 5 |
| `POST` | `/pedidos` | GARCOM | FASE 2 |
| `GET` | `/pedidos` | COZINHEIRO | FASE 3 |
| `PATCH` | `/pedidos/item/:id/status` | COZINHEIRO | FASE 3 |
| `PATCH` | `/pedidos/item/:id/retirar` | GARCOM | FASE 4 |
| `PATCH` | `/pedidos/item/:id/marcar-entregue` | GARCOM | FASE 4 |

---

## Papéis Reais Testados

| Papel | Token | Ações Positivas | Ações Negativas (403) |
|-------|-------|-----------------|----------------------|
| **CAIXA** | `caixaToken` | check-in, abre caixa, fecha comanda, fecha caixa, consulta resumo | criar pedido |
| **GARCOM** | `garcomToken` | check-in, cria comanda, cria pedido, retira item, entrega item, check-out | fechar caixa, marcar item entregue por cozinheiro |
| **COZINHEIRO** | `cozinheiroToken` | check-in, visualiza pedidos, marca EM_PREPARO, marca PRONTO, check-out | fechar comanda, marcar entregue |
| **ADMIN** | `adminToken` | consulta analytics `/caixa/analytics/resumo` | — |
| **GERENTE** | `gerenteToken` | consulta analytics `/caixa/analytics/resumo` | — |

---

## Fases do Teste (30 casos)

### FASE 1 — Turnos e Caixa (4 testes)
- CAIXA faz check-in com seu token (ignora `funcionarioId` do body — token prevalece)
- GARCOM faz check-in
- COZINHEIRO faz check-in
- CAIXA abre caixa vinculado ao turno (`valorInicial: 100`)

### FASE 2 — GARCOM Cria Comanda e Pedido (3 testes)
- GARCOM cria comanda na mesa via rota pública com `x-tenant-id`
- GARCOM cria pedido com itens (`Produto Jornada E2E`, qty=2, total=60.00)
- GARCOM visualiza comanda aberta

### FASE 3 — COZINHEIRO Prepara Item (3 testes)
- COZINHEIRO visualiza lista de pedidos pendentes
- COZINHEIRO marca item como `EM_PREPARO`
- COZINHEIRO marca item como `PRONTO`

### FASE 4 — GARCOM Retira e Entrega (3 testes)
- GARCOM retira item pronto (`/retirar`)
- COZINHEIRO **não consegue** marcar item como entregue → **403**
- GARCOM marca item como `ENTREGUE`

### FASE 5 — CAIXA Fecha Comanda (2 testes)
- CAIXA fecha comanda com `FormaPagamento.PIX` (venda registrada automaticamente no caixa)
- CAIXA verifica resumo do caixa: status `ABERTO`, `totalVendas = 60`, movimentação tipo `VENDA`

### FASE 6 — CAIXA Fecha Caixa (2 testes)
- CAIXA fecha caixa (`valorInformadoPix: 60`, `diferencaTotal ≈ 0`)
- CAIXA verifica que caixa está `FECHADO` via resumo

### FASE 7 — ADMIN/GERENTE Consulta Resumo Financeiro (2 testes)
- ADMIN acessa `GET /caixa/analytics/resumo?periodo=hoje` → 200
- GERENTE acessa `GET /caixa/analytics/resumo?periodo=hoje` → 200

### FASE 8 — Casos Negativos de RBAC (5 testes)
- CAIXA **não cria pedido** → 403
- GARCOM **não fecha caixa** → 403
- COZINHEIRO **não fecha comanda** → 403
- COZINHEIRO **não fecha caixa** → 403
- Sem token → 401 em rotas protegidas

### FASE 9 — Isolamento Multi-Tenant (1 teste)
- GARCOM de tenant externo tenta acessar comanda deste tenant → **404**

### FASE 10 — Check-out Operacional (3 testes)
- GARCOM faz check-out
- COZINHEIRO faz check-out
- CAIXA faz check-out

---

## Correções Aplicadas no Arquivo de Teste

| # | Problema Encontrado | Causa Raiz | Fix Aplicado |
|---|---------------------|------------|--------------|
| 1 | `expect(res.body.valorInicial).toBe(100)` falha | TypeORM `decimal` → PostgreSQL retorna string `"100.00"` | `parseFloat(res.body.valorInicial)` |
| 2 | `expect(res.body.total).toBe(60)` falha | Idem — campo `total` tipo `decimal` | `parseFloat(res.body.total)` |
| 3 | `expect(res.body.totalVendas).toBe(60)` falha | Idem — `totalVendas` calculado com `Number()` mas serializado como string | `parseFloat(res.body.totalVendas)` |
| 4 | `res.body.aberturaCaixa` é `undefined` | `getResumoCaixa()` retorna campo `abertura`, não `aberturaCaixa` | `res.body.abertura.status` |
| 5 | `diferencaTotal = 100` (esperado < 0.01) | Teste enviava `valorInformadoDinheiro: 100` mas venda foi inteiramente em PIX | `valorInformadoDinheiro: 0` |
| 6 | `itemPedidoId = undefined` (7 cascatas) | Era consequência direta do erro #2 — teste parava antes de salvar o ID | Resolvido pelo fix #2 |
| 7 | `DELETE FROM turnos_funcionarios` falha na limpeza | Nome real da tabela é `turnos_funcionario` (sem 's') | Corrigido para `turnos_funcionario` |

---

## Problemas de Ambiente Resolvidos (não de código)

| Categoria | Problema | Resolução |
|-----------|----------|-----------|
| [AMBIENTE] | `backend/.env` com CRLF — `DB_PASSWORD` continha `\r` | Reescrito com LF puro via `[System.IO.File]::WriteAllText` |
| [AMBIENTE] | `ConfigModule.forRoot()` reclamava de variáveis ausentes | `backend/.env` criado a partir de `backend/.env.example` |
| [DOCKER] | Container DB não subia | `docker compose up -d` executado da raiz do projeto |
| [DOCKER/REDE] | Porta 5432 ocupada por PostgreSQL nativo Windows | Container recriado mapeado em `5433` |
| [BANCO] | `relation "plans" does not exist` | `typeorm schema:sync` + `run-migrations` no banco novo |
| [BANCO] | Autenticação falha mesmo com senha correta | Node.js no Windows conectava ao PG nativo (porta 5432), não ao container |

---

## Resultado Final

```
Test Suites: 1 passed, 1 total
Tests:       30 passed, 30 total
Snapshots:   0 total
Time:        ~18s
```

**Comando de validação:**

```powershell
# Carregar variáveis do backend/.env no processo PowerShell
$lines = Get-Content "backend\.env" | Where-Object { $_ -match '^[A-Za-z_][A-Za-z0-9_]*=' }
foreach ($line in $lines) {
  $idx = $line.IndexOf('=')
  $key = $line.Substring(0, $idx).Trim()
  $val = $line.Substring($idx + 1).Trim()
  [System.Environment]::SetEnvironmentVariable($key, $val, 'Process')
}

# Executar o teste (a partir de backend/)
npx jest --config ./test/jest-e2e.json --testPathPattern=jornada-operacional-papeis-reais --runInBand
```

---

## Riscos Residuais

| Risco | Severidade | Observação |
|-------|-----------|------------|
| PostgreSQL nativo Windows (porta 5432) conflita com container | Médio | Mitigado com `DB_PORT=5433` no `backend/.env` local. Não afeta produção nem CI. |
| `backend/.env` não commitado | Baixo | Esperado — gitignored. Deve ser documentado no onboarding. |
| `REDIS_PORT=6380` diverge do docker-compose (6379 interno) | Baixo | Mapeamento externo correto. Apenas para execução fora do container. |
| Teste sequencial com `--runInBand` | Baixo | Necessário por compartilhar estado (IDs entre fases). Aceitável para E2E. |
| `diferencaTotal` depende de não enviar valores informados incorretos | Baixo | Documentado no teste. Valor `valorInformadoDinheiro: 0` é semanticamente correto. |

---

## Próxima Sprint Recomendada

**Sprint 2.6 — Jornada Pública QR / Cliente**

Cobrir o fluxo do cliente sem autenticação:
- `GET /comandas/:id` (QR Code público)
- `GET /evento/:slug` (landing page pública)
- `POST /avaliacoes` (feedback por comanda)
- Verificar que rota pública **não** expõe dados de outros tenants
- Verificar comportamento de comanda inexistente vs. de outro tenant

---

## Arquivos Modificados nesta Sprint

| Arquivo | Tipo | Mudança |
|---------|------|---------|
| `backend/test/jornada-operacional-papeis-reais.e2e-spec.ts` | Teste E2E | Criação completa + 7 correções de asserção |
| `backend/.env` | Config local | Criado para execução fora do container (`DB_PORT=5433`, `REDIS_PORT=6380`) |
| `docs/sessions/2026-06-19/RELATORIO_SPRINT_2_5_JORNADA_OPERACIONAL_E2E.md` | Documentação | Este arquivo |

**Nenhum arquivo de produção foi alterado.**
