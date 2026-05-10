# Estratégia RLS Multi-Tenant — Progressão Controlada

**Data:** 2026-05-09  
**Fase:** 5 — RLS híbrido sem quebrar produção  
**Status:** ✅ Implementado (legacy ativo em produção)

---

## 1. Visão Geral

O pub-system usa **isolamento multi-tenant por filtro ORM** (`WHERE tenant_id = $1`) em todas as queries. Isso já garante separação de dados entre tenants.

A estratégia RLS progressiva adiciona uma **segunda camada de proteção** via PostgreSQL Row Level Security, sem remover os filtros ORM existentes, e **sem bloquear produção**.

```
┌─────────────────────────────────────────────────────────────────┐
│                     PROTEÇÃO MULTI-TENANT                       │
│                                                                 │
│  Camada 1 (sempre ativa):   Filtros ORM WHERE tenant_id = $1   │
│  Camada 2 (progressiva):    PostgreSQL RLS via TENANT_SECURITY_ │
│                             MODE                               │
└─────────────────────────────────────────────────────────────────┘
```

---

## 2. Os Três Modos

### `legacy` — **PADRÃO OBRIGATÓRIO**

```bash
TENANT_SECURITY_MODE=legacy
```

- Filtros ORM por `tenant_id` continuam exatamente como antes
- Zero mudança de comportamento
- Nenhum contexto SQL é configurado
- Sem warnings extras
- **Usar em produção**

### `hybrid` — Diagnóstico Ativo

```bash
TENANT_SECURITY_MODE=hybrid
```

- Mantém todos os filtros ORM (`tenant_id = $1`)
- **Adicionalmente:** tenta `SET app.current_tenant_id` na sessão PostgreSQL
  - Se o SET falhar → silencioso (nunca bloqueia)
- Emite `WARN [RLS_RISK] TENANT_CONTEXT_MISSING` quando:
  - Rota protegida não tem tenant identificado
  - Útil para diagnóstico antes de ativar strict
- Emite `DEBUG [RLS_RISK] SUPER_ADMIN_BYPASS` para SUPER_ADMIN (intencional)
- **Não bloqueia nenhuma requisição**
- Usar para: validação antes de ativar RLS policies reais

### `strict` — Reservado para Futuro

```bash
TENANT_SECURITY_MODE=strict
TENANT_SECURITY_STRICT_CONFIRM=true  # obrigatório
```

- **NUNCA ativar em produção sem:**
  1. Políticas RLS criadas e testadas em staging
  2. Validação de SUPER_ADMIN bypass
  3. Validação de jobs/queues/WebSocket
  4. TENANT_SECURITY_STRICT_CONFIRM=true explícito
- Sem TENANT_SECURITY_STRICT_CONFIRM=true → cai para hybrid automaticamente
- Comportamento atual: igual a hybrid (implementação futura adicionará enforce)

---

## 3. Configuração por Ambiente

| Ambiente | Valor recomendado | Observação |
|----------|------------------|------------|
| **Produção** | `legacy` | Nunca mudar sem auditoria completa |
| **Staging** | `hybrid` | Para diagnóstico e validação |
| **Dev local** | `legacy` ou `hybrid` | A critério do desenvolvedor |
| **Testes CI** | `legacy` | Padrão nos testes automatizados |

---

## 4. Arquitetura de Implementação

### 4.1 `getTenantSecurityMode()`
**Arquivo:** `src/common/tenant/tenant-security-mode.ts`

```typescript
// Retorna o modo ativo com cache (lê process.env uma vez)
const mode = getTenantSecurityMode(); // → 'legacy' | 'hybrid' | 'strict'

// Verifica se modo atual é pelo menos X
isTenantSecurityModeAtLeast(TenantSecurityMode.HYBRID); // → boolean

// Reset de cache (apenas em testes)
_resetTenantSecurityModeCache();
```

### 4.2 `TenantRlsMiddleware`
**Arquivo:** `src/common/tenant/tenant-rls.middleware.ts`

Fluxo de decisão:

```
request chega
     │
     ▼
getTenantSecurityMode()
     │
     ├─ HYBRID ou STRICT → applyHybridMode(req)
     │   ├─ tenantId presente → SET app.current_tenant_id (best-effort)
     │   ├─ tenantId ausente + rota protegida → WARN TENANT_CONTEXT_MISSING
     │   ├─ SUPER_ADMIN → DEBUG SUPER_ADMIN_BYPASS
     │   └─ rota pública → sem log
     │
     └─ LEGACY → lógica original (RLS_ENABLED / RLS_DRY_RUN)
         ├─ ambos false → next() (fase 0)
         ├─ DRY_RUN=true → audita riscos sem bloquear
         └─ ENABLED=true → SET app.current_tenant_id (ativo)
```

### 4.3 `TenantRlsSubscriber`
**Arquivo:** `src/common/tenant/tenant-rls.subscriber.ts`

- Seta `SET LOCAL app.current_tenant_id` em INSERT/UPDATE/DELETE via TypeORM
- Apenas quando `entity.tenantId` está disponível
- Nunca bloqueia — silencioso em caso de falha
- Funciona independente do `TENANT_SECURITY_MODE`

---

## 5. Roadmap de Migração

### Fase atual: Legacy (Produção)
- [x] Filtros ORM por tenant_id em todos os repositories
- [x] TenantGuard bloqueando acesso cross-tenant
- [x] TenantInterceptor validando JWT tenant vs URL tenant
- [x] TENANT_SECURITY_MODE=legacy disponível

### Próxima fase: Hybrid (Staging)
- [ ] Ativar `TENANT_SECURITY_MODE=hybrid` em staging
- [ ] Monitorar warnings `TENANT_CONTEXT_MISSING` por 1 semana
- [ ] Corrigir todos os endpoints que geram warnings
- [ ] Validar que SUPER_ADMIN continua global
- [ ] Validar health checks, WebSocket, filas

### Fase futura: Strict (Sem data definida)
- [ ] Criar RLS policies em staging
- [ ] Testar policies com pg_stat_activity
- [ ] Validar SUPER_ADMIN bypass via SET ROLE
- [ ] Validar jobs BullMQ (connection pool separado)
- [ ] Ativar TENANT_SECURITY_MODE=strict + TENANT_SECURITY_STRICT_CONFIRM=true em staging
- [ ] Somente após 30 dias estável em staging → considerar produção

---

## 6. O que NÃO fazer

| Ação | Risco | Status |
|------|-------|--------|
| Ativar `strict` em produção | Bloqueia todos os tenants se policies faltarem | ❌ Proibido |
| Remover filtros ORM (`WHERE tenant_id`) | Elimina camada 1 de proteção | ❌ Proibido |
| Executar migrations RLS sem staging | Pode bloquear queries legítimas | ❌ Proibido |
| Bloquear SUPER_ADMIN | Impede operação administrativa | ❌ Proibido |
| Mudar schema de tabelas existentes | Exige migration cautelosa | ❌ Proibido nesta fase |

---

## 7. Rollback

```bash
# Rollback imediato: voltar para legacy
TENANT_SECURITY_MODE=legacy
# Restart do backend: docker restart pub-backend

# Rollback completo de RLS (se ativo):
RLS_ENABLED=false
RLS_DRY_RUN=false
TENANT_SECURITY_MODE=legacy
# docker restart pub-backend
```
