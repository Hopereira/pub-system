# Testes E2E e Personas — Pub System

**Fase:** 11/12  
**Data de implementação:** 2026-05-23  
**Ferramenta:** Playwright 1.57 (`@playwright/test`)

---

## Estrutura

```
frontend/
├── playwright.config.ts          # Config com projetos smoke + chromium + firefox + webkit
├── e2e/
│   ├── auth.spec.ts              # Auth smoke + login por persona + multi-aba CRÍTICO
│   ├── pedidos.spec.ts           # Fluxo de pedidos/comandas/cozinha (condicionais)
│   ├── helpers/
│   │   └── personas.ts           # Helpers de login por cargo
│   └── specs/
│       ├── public-status.spec.ts # /status pública (sem login) — @smoke
│       ├── super-admin.spec.ts   # Painel Super Admin — @smoke
│       ├── operacional.spec.ts   # Garçom, Caixa, Cozinheiro — @smoke
│       ├── plan-features.spec.ts # Feature gates por plano — @smoke
│       └── support.spec.ts       # Suporte tenant + Super Admin — @smoke

backend/
└── scripts/
    └── seed-e2e.ts               # Seed de usuários E2E (idempotente)
```

---

## Scripts

| Script | Credenciais? | CI? | Descrição |
|--------|-------------|-----|-----------|
| `npm run test:e2e:public-smoke` | ❌ Não | ✅ Sim | 9 testes sem credenciais — CI seguro |
| `npm run test:e2e:smoke` | ✅ Sim | ⚠️ Manual | 34 testes `@smoke` — requer `.env.e2e` + `seed:e2e` |
| `npm run test:e2e` | ✅ Sim | ❌ Não | Suite completa chromium |
| `npm run test:e2e:ui` | ✅ Sim | ❌ Não | Playwright UI mode |
| `npm run test:e2e:headed` | ✅ Sim | ❌ Não | Browser visível |
| `npm run test:e2e:debug` | ✅ Sim | ❌ Não | Debug mode |
| `npm run test:e2e:report` | — | — | Abrir relatório HTML |

### Diferença entre `public-smoke` e `smoke`

| Aspecto | `public-smoke` | `smoke` |
|---------|---------------|---------|
| Arquivo | `specs/public-smoke.spec.ts` | Todos `@smoke` em 6 arquivos |
| Credenciais | ❌ Zero | ✅ `E2E_*_EMAIL/PASSWORD` |
| Seed necessário | ❌ Não | ✅ `npm run seed:e2e` |
| CI | ✅ Roda automaticamente | ⚠️ Manual / workflow_dispatch |
| Testes | 9 | 34 |
| Objetivo | Não-regressão de rotas/login — CI always-on | Personas completas — validação de ambiente |

**Backend:**

```bash
cd backend && npm run seed:e2e   # Cria usuários E2E no banco de teste
```

---

## Configuração do Ambiente

1. Copiar `env.e2e.example` (raiz do repo) para `frontend/.env.e2e`
2. Preencher credenciais sem valores reais
3. Se novo ambiente: rodar `cd backend && npm run seed:e2e`
4. Iniciar backend e frontend local
5. Executar `cd frontend && npm run test:e2e:smoke`

### Variáveis obrigatórias

```env
PLAYWRIGHT_BASE_URL=http://localhost:3001
E2E_SUPERADMIN_EMAIL=...
E2E_SUPERADMIN_PASSWORD=...
E2E_ADMIN_EMAIL=...
E2E_ADMIN_PASSWORD=...
E2E_GARCOM_EMAIL=...
E2E_GARCOM_PASSWORD=...
E2E_CAIXA_EMAIL=...
E2E_CAIXA_PASSWORD=...
E2E_COZINHEIRO_EMAIL=...
E2E_COZINHEIRO_PASSWORD=...
E2E_TENANT_SLUG=e2e-demo
```

---

## Projetos Playwright

| Projeto | Browsers | Credenciais | Uso |
|---------|---------|------------|-----|
| `public-smoke` | Chrome | ❌ Não | CI automático — 9 testes sem deps |
| `smoke` | Chrome | ✅ Sim | `@smoke` completo — validação manual |
| `chromium` | Chrome | ✅ Sim | Suite completa local |
| `firefox` | Firefox | ✅ Sim | Suite completa local |
| `webkit` | Safari | ✅ Sim | Suite completa local |

---

## Personas cobertas

| Persona | Cargo | Redireciona para | Spec |
|---------|-------|-----------------|------|
| Super Admin | SUPER_ADMIN | `/super-admin` | `super-admin.spec.ts` |
| Admin tenant | ADMIN | `/dashboard` | `operacional.spec.ts` |
| Garçom | GARCOM | `/garcom` | `operacional.spec.ts` |
| Caixa | CAIXA | `/caixa` | `operacional.spec.ts` |
| Cozinheiro | COZINHEIRO | `/cozinha` ou `/dashboard/operacional/:id` | `operacional.spec.ts` |
| Cliente (QR) | público | `/comanda/:id` | _pendente — sem dados seed_ |

---

## Testes @smoke (34 no total)

### Auth (`auth.spec.ts`) — 4 smoke
- Página de login carrega
- Credencial inválida mostra mensagem amigável
- Rota protegida redireciona para login
- Rota `/super-admin` redireciona para login sem autenticação

### Status Pública (`public-status.spec.ts`) — 3 smoke
- `/status` abre sem login
- Título/heading visível
- Não expõe tokens/secrets no DOM

### Super Admin (`super-admin.spec.ts`) — 7 smoke
- Dashboard carrega
- `/super-admin/tenants` lista tenants
- `/super-admin/notificacoes` abre
- `/super-admin/incidentes` abre
- `/super-admin/backups` abre
- `/super-admin/leads` abre
- `/super-admin/suporte` abre

### Operacional (`operacional.spec.ts`) — 12 smoke
- Admin acessa `/dashboard` sem logout indevido
- Garçom redireciona, vê tela, não acessa `/super-admin`, não acessa `/dashboard/admin`
- Caixa redireciona, vê tela, não acessa `/super-admin`
- Cozinheiro redireciona, vê tela
- **Non-regression turno:** `sessionStorage['access_token']` existe após login operacional

### Plan Features (`plan-features.spec.ts`) — 4 smoke
- Dashboard carrega (feature básica FREE)
- `/dashboard/cardapio` abre sem bloqueio
- Feature bloqueada exibe mensagem de upgrade amigável
- Tela de planos/configurações abre sem crash

### Suporte (`support.spec.ts`) — 4 smoke
- `/suporte` abre sem crash
- Não expõe dados de outros tenants
- Formulário de ticket aparece
- Super Admin vê lista de tickets

---

## Teste Multi-aba (crítico)

**Arquivo:** `auth.spec.ts` — describe `Auth — Multi-aba`

Valida que `sessionStorage['access_token']` é isolado por contexto de browser (aba):
- Aba 1 (Admin) e Aba 2 (Garçom) têm tokens diferentes
- Login na Aba 2 não sobrescreve o token da Aba 1
- Aba 1 permanece em `/dashboard` (sem redirecionar para `/login`)

Este teste é a **não-regressão do bug histórico** corrigido em 2026-05-16.

---

## Testes condicionais (pulados sem credenciais)

Todos os testes que dependem de credenciais reais usam:

```typescript
test.skip(!process.env.E2E_ADMIN_EMAIL, 'Pulado: configurar .env.e2e');
```

Isso garante que os testes **não falham** em ambientes sem as variáveis configuradas — apenas são pulados com mensagem clara.

---

## Segurança

- Nunca commitar `.env.e2e` (bloqueado por `.gitignore`)
- `env.e2e.example` na raiz é seguro de commitar (sem valores reais)
- Helpers nunca logam senhas ou tokens
- Traces/screenshots não contêm `access_token` hardcoded
- Script `seed-e2e.ts` bloqueia execução contra hosts de produção
- Nenhum teste bate em `api.pubsystem.com.br`

---

## CI/CD

Os testes E2E **não estão no CI principal** atualmente (não quebram pipeline).

Estratégia recomendada:

| Fase | Execução |
|------|---------|
| **Agora** | Manual local com `npm run test:e2e:smoke` |
| **Futuro próximo** | Workflow manual `workflow_dispatch` no GitHub Actions |
| **Após estabilização** | PR automático com `--project=smoke` |

---

## Divergências documentadas

| Arquivo | Problema | Status |
|---------|---------|--------|
| `docs/auth/employee-session-8h-policy.md` | Descrevia logout após 8h (comportamento antigo) | ✅ **Corrigida nesta fase** |
| `docs/current/PERMISSOES.md` | GERENTE listado como podendo criar/editar produto e mesa | ✅ **Corrigida Sprint 1.5/1.6 (2026-06-19)** |
| `docs/current/ARQUITETURA.md` | GERENTE descrito como “não usado em nenhum @Roles()” | ✅ **Corrigida Sprint 1.6 (2026-06-19)** |
| `docs/personas/personas-e-casos-de-uso.md` | Caso de uso GERENTE incluía criar/editar produto e mesa | ✅ **Corrigida Sprint 1.5/1.6 (2026-06-19)** |
| `docs/archive/2026-05-docs-cleanup/roteiro-testes-personas-manual-2026-04-02.md` | Roteiro manual arquivado — referencia produção e credenciais `$TEST_*`. Arquivado em 2026-05-24. A estrutura E2E automatizada é a fonte de verdade. | ✅ Arquivado |

---

## Seed E2E

**Arquivo:** `backend/scripts/seed-e2e.ts`

- Idempotente (re-execução apenas atualiza senhas)
- Bloqueia execução contra hosts de produção
- Cria: Super Admin (sem tenant) + 4 funcionários no tenant `e2e-demo`
- Requer variáveis `E2E_*` no ambiente

```bash
cd backend
# Com .env preenchido:
npm run seed:e2e
```

---

## Próximos passos sugeridos

1. Criar seed completo com ambientes, mesas e produtos para o tenant `e2e-demo`
2. Adicionar `data-testid` estáveis nas telas principais (cardápio, mesas, pedidos)
3. Adicionar workflow GitHub Actions `e2e-smoke` com `workflow_dispatch`
4. Ampliar cobertura: fluxo de pedido completo (Garçom → Cozinha → Entrega)
5. Adicionar teste de cliente via QR (comanda pública)
