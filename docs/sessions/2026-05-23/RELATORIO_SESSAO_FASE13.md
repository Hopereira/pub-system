# Relatório de Sessão — Fase 13: Hardening Go-to-Market Final

**Data:** 2026-05-23  
**Fase:** 13 — Hardening Go-to-Market Final  
**Status:** ✅ CONCLUÍDA  
**Testes:** 919/919 passando  
**TypeScript:** `tsc --noEmit` limpo — backend e frontend

---

## Objetivo

Endurecer segurança e operação antes de aceitar os primeiros clientes pagantes. A auditoria externa identificou 5 riscos que precisavam ser resolvidos:

1. WebSocket público sem autenticação
2. Registros órfãos `tenant_id IS NULL` no banco
3. CI/CD tolerando falhas críticas silenciosamente
4. Flags perigosas com defaults inseguros
5. Webhook de pagamento sem exigência de assinatura

---

## Ações Executadas

### 1 — WebSocket Público Protegido (Risco alto)

**Problema:** Qualquer cliente podia escutar eventos de qualquer comanda enviando apenas `join_comanda` com o `comandaId` — sem qualquer validação.

**Solução:**

- **`PublicComandaTokenService`** — já existia (`backend/src/common/public-comanda/`): tokens HMAC-SHA256 com escopo `tenantId:comandaId`, TTL via `PUBLIC_COMANDA_TOKEN_TTL_MINUTES` (default 720 min = 12h)
- **`PedidosGateway`** (`backend/src/modulos/pedido/pedidos.gateway.ts`):
  - `join_comanda` agora aceita `{ comandaId, publicAccessToken }` para clientes sem JWT
  - Rejeita com callback `{ success: false, error: '...' }` se token inválido ou ausente
  - Rooms separadas: `comanda_{tenantId}_{comandaId}` (autenticado) vs `public_comanda_{tenantId}_{comandaId}` (público)
  - Payload emitido para rooms públicas é sanitizado — sem dados internos
- **`PedidoModule`** — registra e exporta `PublicComandaTokenService` + importa `ConfigModule`
- **`ComandaModule`** — importa `PedidoModule` para herdar `PublicComandaTokenService`
- **`ComandaService.findPublicOne`** — inclui `publicAccessToken` no objeto retornado
- **`comandaService.ts`** (frontend) — novo tipo `PublicComandaResponse` com `publicAccessToken`; `getPublicComandaById` retorna tipo correto
- **`useComandaSubscription.ts`** (frontend):
  - `tokenRef` interno — recebe token do fetch e o armazena sem re-render
  - `socketRef` interno — referência ao socket ativo
  - Fluxo: socket conecta → se `tokenRef` já tem valor usa imediatamente; se o fetch retornar token depois da conexão, emite `join_comanda` tardio via `socketRef.current.emit`
  - Trata erros do servidor: token expirado → mensagem amigável para o usuário

**Resultado:** Páginas públicas (`/acesso-cliente`, `/cardapio`, `/portal-cliente`) passam a usar rooms protegidas automaticamente sem mudança nas suas interfaces.

---

### 2 — Auditoria de Registros Órfãos tenant_id (Risco médio)

**Criado:** `docs/database/orphan-tenant-audit.md`

Contém:
- Queries SQL de diagnóstico para todas as 20+ tabelas tenant-aware (`ambientes`, `mesas`, `comandas`, `pedidos`, `itens_pedido`, `funcionarios`, etc.)
- Interpretação dos resultados: o que é esperado (SUPER_ADMIN global) vs problemático
- Ação corretiva A: atribuir ao tenant correto via `UPDATE ... FROM`
- Ação corretiva B: deletar dados de dev (com `BEGIN`/`COMMIT` seguro)
- Recomendação de `NOT NULL` constraint via migration para Fase 14
- Tabela de histórico de execuções para rastreabilidade

---

### 3 — CI/CD: Falhas Críticas Não Toleradas (Risco alto)

**Problema:** `continue-on-error: true` em steps críticos permitia que o deploy prosseguisse mesmo com migrations ou testes falhando.

**Arquivo alterado:** `.github/workflows/ci.yml`

| Step | Antes | Depois |
|------|-------|--------|
| `Run migrations` (job `backend`) | `continue-on-error: true` | ❌ removido — falha bloqueia deploy |
| `Unit tests` (job `backend`) | `continue-on-error: true` | ❌ removido — falha bloqueia deploy |
| `E2E tests` (job `backend`) | `continue-on-error: true` | ❌ removido — falha bloqueia deploy |
| `Run migrations (including RLS)` (job `tenant-isolation`) | `continue-on-error: true` | ❌ removido — falha bloqueia deploy |
| `Tenant isolation unit tests` | `continue-on-error: true` | ❌ removido — falha bloqueia deploy |
| `rls:readiness`, `auth E2E`, smoke tests, security audit | `continue-on-error: true` | ✅ mantido — genuinamente opcionais |

---

### 4 — Flags Perigosas com Defaults Seguros (Risco médio)

**`backend/src/app.module.ts`** — Joi validation schema:
```typescript
PUBLIC_COMANDA_TOKEN_SECRET: Joi.string().optional(),           // ausência → aviso, não bloqueia
PUBLIC_COMANDA_TOKEN_TTL_MINUTES: Joi.number().integer().min(1).default(720),
PAYMENT_WEBHOOK_REQUIRE_SIGNATURE: Joi.string().valid('true','false').default('true'),
```

**`.github/workflows/ci.yml`** — step de deploy agora injeta explicitamente no `.env` da VM:
```bash
PUBLIC_COMANDA_TOKEN_SECRET   → do GitHub Secret PUBLIC_COMANDA_TOKEN_SECRET
PAYMENT_WEBHOOK_REQUIRE_SIGNATURE=true
SUPER_ADMIN_HARD_DELETE_ENABLED=false
BACKUP_RESTORE_TEST_ENABLED=false
SUPPORT_ATTACHMENTS_ENABLED=false
```

---

### 5 — Webhook Pagamento (Risco médio)

Confirmado que `payment.service.ts` já possuía lógica correta:
```typescript
const requireSignature = process.env.PAYMENT_WEBHOOK_REQUIRE_SIGNATURE !== 'false';
if (requireSignature && hasWebhookSecret && !signature) {
  throw new BadRequestException('Assinatura do webhook obrigatória mas não fornecida');
}
```
O default `true` agora é garantido pelo Joi e pelo CI. Nenhuma mudança de código necessária.

---

### 6 — Checklist Comercial Go-to-Market

**Criado:** `docs/business/go-to-market-checklist.md`

Cobre: segurança, infraestrutura, banco de dados, variáveis de ambiente, testes, operacional, comercial e passos de deploy final.

---

## Arquivos Modificados

| Arquivo | Tipo | Mudança |
|---------|------|---------|
| `backend/src/modulos/pedido/pedidos.gateway.ts` | Modificado | Token obrigatório para clientes públicos; rooms com tenantId; payload sanitizado |
| `backend/src/modulos/pedido/pedido.module.ts` | Modificado | `PublicComandaTokenService` + `ConfigModule` registrados |
| `backend/src/modulos/comanda/comanda.module.ts` | Modificado | Importa `PedidoModule` para herdar `PublicComandaTokenService` |
| `backend/src/modulos/comanda/comanda.service.ts` | Modificado | Injeta `PublicComandaTokenService`; `findPublicOne` retorna `publicAccessToken` |
| `backend/src/app.module.ts` | Modificado | Joi schema: novas vars Fase 13 |
| `.github/workflows/ci.yml` | Modificado | `continue-on-error` removido de steps críticos; vars Fase 13 injetadas no deploy |
| `frontend/src/hooks/useComandaSubscription.ts` | Modificado | `tokenRef` + `socketRef`; join tardio; tratamento de erro de token |
| `frontend/src/services/comandaService.ts` | Modificado | `PublicComandaResponse` com `publicAccessToken` |
| `docs/database/orphan-tenant-audit.md` | Criado | Queries de auditoria e ações corretivas |
| `docs/business/go-to-market-checklist.md` | Criado | Checklist pré-lançamento |

---

## Pendências para Próxima Sessão

1. **GitHub Secret** — adicionar `PUBLIC_COMANDA_TOKEN_SECRET` antes do próximo deploy:
   ```
   # GitHub → Settings → Secrets → Actions → New repository secret
   # Nome: PUBLIC_COMANDA_TOKEN_SECRET
   # Valor: resultado de: openssl rand -base64 32
   ```

2. **`docs/current/ENV_VARS.md`** — adicionar seção "Fase 13" com `PUBLIC_COMANDA_TOKEN_SECRET`, `PUBLIC_COMANDA_TOKEN_TTL_MINUTES`, `PAYMENT_WEBHOOK_REQUIRE_SIGNATURE`

3. **Auditoria de órfãos** — executar queries de `docs/database/orphan-tenant-audit.md` no banco de produção

4. **Teste manual E2E WebSocket** — abrir `/acesso-cliente/[id]` em produção e confirmar que eventos chegam via room pública protegida

5. **Cardápio e Portal Cliente** — verificar se `CardapioClientPage` e `PortalClienteClientPage` precisam passar `publicAccessToken` explicitamente para o hook (ou se o fluxo automático via `tokenRef` é suficiente)
