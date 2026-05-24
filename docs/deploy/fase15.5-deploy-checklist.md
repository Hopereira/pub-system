# Deploy Checklist — Fase 15.5 (Payment Gateway Security)

**Commit:** `c11689a`  
**Branch:** `main`  
**Data:** 2026-05-24  
**Criticidade:** 🔴 Alta — nova tabela no banco (`payment_configs`) e migration nova

---

## ⚠️ POR QUE ESTA FASE É CRÍTICA

- `payment_configs` **nunca teve migration antes** — foi criada via `synchronize` em dev
- A coluna `homologationStatus` é nova — sem a migration, qualquer query no gateway vai quebrar
- `PAYMENT_WEBHOOK_REQUIRE_SIGNATURE=true` deve estar no `.env` de produção ou webhooks serão rejeitados

---

## PRÉ-DEPLOY

- [ ] **Backup recente confirmado**
  ```bash
  # Na Oracle VM:
  docker exec pub-postgres pg_dump -U $DB_USER $DB_DATABASE > backup_pre_fase15.5_$(date +%Y%m%d_%H%M%S).sql
  ```

- [ ] **`.env` produção tem `PAYMENT_WEBHOOK_REQUIRE_SIGNATURE=true`**
  ```bash
  grep PAYMENT_WEBHOOK_REQUIRE_SIGNATURE /caminho/.env
  # deve retornar: PAYMENT_WEBHOOK_REQUIRE_SIGNATURE=true
  ```
  > Valor já definido em `.env.example`. Se a var não existir no `.env` de produção, adicionar manualmente.

---

## DEPLOY (CI/CD automático via `git push main`)

O deploy backend roda:
1. `git pull`
2. `docker build`
3. `run-migrations.ts` — **a nova migration `1749100000000-CreatePaymentConfigsAndHomologationStatus` será aplicada aqui**
4. `docker up`
5. health check

---

## PÓS-DEPLOY

### 1. Confirmar migration aplicada
```sql
-- Na Oracle VM: docker exec -it pub-postgres psql -U <user> -d <db>
SELECT name, "executedAt"
FROM migrations
WHERE name LIKE '%Payment%'
ORDER BY "executedAt" DESC
LIMIT 5;
-- Deve retornar: CreatePaymentConfigsAndHomologationStatus1749100000000
```

### 2. Confirmar dados dos gateways
```sql
SELECT gateway, "homologationStatus", enabled, sandbox
FROM payment_configs
ORDER BY gateway;
```

**Resultado esperado:**

| gateway | homologationStatus | enabled | sandbox |
|---|---|---|---|
| `mercado_pago` | `HOMOLOGATED` | depende da config | depende |
| `pagseguro` | `BACKEND_DISABLED` | qualquer | qualquer |
| `picpay` | `SANDBOX_ONLY` | depende da config | `true` |

> Se os registros não existirem ainda (banco zerado em prod), eles serão criados pelo seeder/bootstrap do PaymentService no primeiro uso.

### 3. Validar `/health`
```bash
curl https://api.pubsystem.com.br/health
# Esperado: { "status": "ok" }
```

### 4. Validar painel Super Admin
- Acessar `/super-admin/pagamentos`
- ✅ MercadoPago: sem badge (HOMOLOGATED — badge só aparece para status não-HOMOLOGATED)
- ✅ PicPay: badge âmbar `SANDBOX_ONLY`
- ✅ PagSeguro: badge vermelho `BACKEND_DISABLED`

### 5. Testar bloqueio de gateway não homologado
- Tentar ativar PagSeguro e criar checkout → deve retornar erro no backend
- PicPay deve aparecer no modal com aviso "⚠️ Em homologação — apenas sandbox"

### 6. Testar rejeição de webhook sem assinatura
```bash
# Deve retornar 400 (não 200)
curl -s -o /dev/null -w "%{http_code}" \
  -X POST https://api.pubsystem.com.br/payments/webhooks/mercado_pago \
  -H "Content-Type: application/json" \
  -d '{"type":"payment","data":{"id":"test"}}'
# Esperado: 400
```

---

## ROLLBACK (se necessário)

A migration tem `down()` que dropa apenas a coluna `homologationStatus` — **não dropa a tabela**.

```bash
# Na Oracle VM:
docker exec pub-backend npx typeorm migration:revert
```

O sistema volta a funcionar sem o campo `homologationStatus`. Os checks de homologação
no `PaymentService` retornam para o comportamento de "campo ausente = permitido".

---

## VEREDITO COMERCIAL

| Cenário | Status |
|---|---|
| Piloto com cobrança manual | ✅ Pode seguir |
| MercadoPago sandbox fim a fim | ✅ Próximo passo |
| Cobrança recorrente automática em produção | ⚠️ Só após homologação completa |
| PagSeguro em produção | ❌ Ainda não (IP allowlist ausente) |
| PicPay em produção | ❌ Ainda não (apenas sandbox homologado) |

---

## PRÓXIMO PASSO: Homologação MercadoPago Sandbox

Ver checklist em `docs/integration/payment-gateway-homologation.md`.

Resumo do que falta para `mercado_pago` → cobrança recorrente real:
1. Criar checkout de teste no sandbox → confirmar URL de redirect
2. Simular pagamento aprovado → verificar webhook recebido e processado
3. Confirmar que `tenant.plano` é atualizado após webhook
4. Configurar `webhookSecret` de produção no painel Super Admin
5. Criar 1 cobrança real de R$ 1,00 e confirmar ciclo completo
