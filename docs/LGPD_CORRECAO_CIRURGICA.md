# Relatório — Correção Cirúrgica LGPD/Jurídico — Pub System

**Data:** 2026-05-08  
**Status:** ✅ COMPLETO  
**Build:** ✅ Backend `exit 0` | Frontend `Compiled successfully`  
**Testes:** ✅ 30 suites, 354 testes — ALL PASSING

---

## 1. Resumo Executivo

Correção incremental, reversível e segura para produção de 12 pontos de conformidade LGPD.
Nenhum fluxo existente foi quebrado. Feature flag `LEGAL_ACCEPTANCE_V2_ENABLED=false` (default)
garante que novos campos jurídicos não afetam tenants/usuários existentes.

---

## 2. Alterações Realizadas

### 2.1 Backend

#### `LegalModule` — novo módulo
| Arquivo | Descrição |
|---|---|
| `src/modulos/legal/legal.module.ts` | Módulo NestJS registrado no AppModule |
| `src/modulos/legal/legal.service.ts` | `saveLegalAcceptance()`, `createPrivacyRequest()`, `listPrivacyRequests()`, `updatePrivacyRequestStatus()` |
| `src/modulos/legal/privacy-request.controller.ts` | `POST /privacy-requests` — público, rate limit 5/min |
| `src/modulos/legal/admin-privacy-request.controller.ts` | `GET /admin/privacy-requests`, `PATCH /admin/privacy-requests/:id/status` — requer JWT + ADMIN/SUPER_ADMIN |
| `src/modulos/legal/dto/create-privacy-request.dto.ts` | DTO validado com `class-validator` |

#### `PublicRegistrationController` — atualizado
- Adicionados campos ao DTO: `acceptedTerms`, `acceptedPrivacy`, `acceptedTermsVersion`, `acceptedPrivacyVersion`, `acceptedAt`, `cookieConsentVersion`
- Captura `ip_address` e `user_agent` via `@Req()`
- Validação de aceite obrigatório quando `LEGAL_ACCEPTANCE_V2_ENABLED=true`
- Persistência pós-commit via `LegalService.saveLegalAcceptance()` (não bloqueia em erro)

#### Migration incremental
| Arquivo | Descrição |
|---|---|
| `src/database/migrations/1746970000000-AddLegalIndexesAndColumns.ts` | ADD COLUMN `source` em `legal_acceptances`; índices em `tenant_id`, `user_id`, `document_type`; FK para `tenants(id)` ON DELETE SET NULL; ADD COLUMN `tenant_id`, `user_agent`, `updated_at` em `privacy_requests`; índices em `status` e `tenant_id` |

**Segurança:** somente `ADD INDEX / ADD COLUMN / ADD CONSTRAINT IF NOT EXISTS`. Zero `DROP`. Zero alteração de dados.

#### `AppModule`
- Importa `LegalModule`
- Joi schema adiciona `LEGAL_ACCEPTANCE_V2_ENABLED` com default `'false'`

#### `TenantModule`
- Importa `LegalModule` para disponibilizar `LegalService` ao `PublicRegistrationController`

---

### 2.2 Frontend

#### `/central-de-privacidade` — Server/Client split
| Arquivo | Descrição |
|---|---|
| `page.tsx` | Convertido para Server Component — exporta `metadata` para SEO |
| `CentralPrivacidadeClient.tsx` | Client Component com formulário — chama `POST /privacy-requests` real (remove simulação) |

**Antes:** `await new Promise(r => setTimeout(r, 1500))` (fake)  
**Depois:** `fetch('/privacy-requests')` com protocolo real, sem `Date.now()` fake no badge

#### `/primeiro-acesso` — envio de aceite ao backend
- `handleSubmit` agora inclui `acceptedTerms`, `acceptedPrivacy`, `acceptedTermsVersion`, `acceptedPrivacyVersion`, `acceptedAt`, `cookieConsentVersion` no payload
- `cookieConsentVersion` lido do `localStorage` via `pub_cookie_consent_v1`

#### `CookieConsentProvider`
- Novo: `src/components/legal/CookieConsentProvider.tsx`
- Contexto React com `canUseAnalytics()`, `canUseMarketing()`, `canUseFunctionalCookies()`, `isConsentGiven()`
- Escuta evento `cookieConsentUpdated` disparado pelo `CookieBanner`
- Adicionado ao `layout.tsx` envolvendo toda a aplicação

#### Remoção de `console.log` de produção
| Arquivo | Logs removidos |
|---|---|
| `middleware.ts` | 1 (rewrite log) |
| `app/api/auth/login/route.ts` | 3 (BFF debug) |
| `app/api/auth/refresh/route.ts` | 2 (BFF debug) |
| `app/api/health/route.ts` | 1 (connection test) |
| `app/(auth)/login/page.tsx` | 10 (LOGIN DEBUG v3, redirecionamentos) |
| `hooks/useAmbienteNotification.ts` | 3 (EVENTO RECEBIDO, Inscrevendo) |
| `context/SocketContext.tsx` | 3 (subscribe debug, connect log) |
| `components/cozinha/CozinhaPageClient.tsx` | 4 (Novo pedido, Status, Inscrito) |
| `components/funcionarios/FuncionarioPageClient.tsx` | 2 (connect, atualização) |
| `components/mapa/ConfiguradorMapa.tsx` | 2 (Mesa criada) |

---

### 2.3 Script de verificação
| Arquivo | Comando |
|---|---|
| `backend/scripts/check-legal-tables.ts` | `npm run db:check:legal` |

Verifica: existência das 4 tabelas LGPD, colunas mínimas esperadas, seed de `legal_documents`.  
**Somente leitura** — não faz alterações.

---

## 3. Novos Endpoints

| Método | Rota | Auth | Rate Limit | Descrição |
|---|---|---|---|---|
| `POST` | `/privacy-requests` | Público | 5 req/min/IP | Cria solicitação LGPD com protocolo gerado |
| `GET` | `/admin/privacy-requests` | JWT + ADMIN | Padrão global | Lista solicitações (SUPER_ADMIN: todas; ADMIN: do tenant) |
| `PATCH` | `/admin/privacy-requests/:id/status` | JWT + ADMIN | Padrão global | Atualiza status (PENDING/IN_PROGRESS/COMPLETED/REJECTED) |

---

## 4. Feature Flags

| Flag | Default | Efeito quando `true` |
|---|---|---|
| `LEGAL_ACCEPTANCE_V2_ENABLED` | `false` | Backend exige `acceptedTerms=true` e `acceptedPrivacy=true` no `/registro`; persiste aceites em `legal_acceptances` |
| `NEXT_PUBLIC_LEGAL_ACCEPTANCE_V2_ENABLED` | `false` | Frontend — sem efeito atual (checkboxes já presentes no wizard; flag enviada ao backend) |

---

## 5. Resultados dos Testes

```
Test Suites: 30 passed, 30 total
Tests:       354 passed, 354 total
Snapshots:   0 total
Time:        ~109s
```

**Novos testes adicionados (`legal.service.spec.ts`):**
- `saveLegalAcceptance` — skip quando flag off ✅
- `saveLegalAcceptance` — insert quando flag on ✅
- `saveLegalAcceptance` — não lança se DB falhar (non-blocking) ✅
- `createPrivacyRequest` — cria com protocolo ✅
- `createPrivacyRequest` — lança ForbiddenException para tipo inválido ✅
- `createPrivacyRequest` — sanitiza inputs longos ✅
- `updatePrivacyRequestStatus` — lança para status inválido ✅
- `updatePrivacyRequestStatus` — atualiza quando válido ✅
- `listPrivacyRequests` — filtra por tenant quando fornecido ✅
- `listPrivacyRequests` — sem filtro para super admin ✅

---

## 6. Riscos e Mitigações

| Risco | Mitigação |
|---|---|
| FK `fk_legal_acc_tenant` quebra em dados órfãos | `ON DELETE SET NULL` + `IF NOT EXISTS` na migration |
| `saveLegalAcceptance` falha não bloqueia cadastro | try/catch — erro apenas logado, não propagado |
| Rate limit 5/min em `/privacy-requests` muito restrito | Ajustável via `@Throttle({ default: { ttl, limit } })` sem migration |
| Ativação da flag em produção | Setar `LEGAL_ACCEPTANCE_V2_ENABLED=true` apenas após confirmar migration executada |

---

## 7. Checklist de Deploy

- [ ] Executar migration: `npm run typeorm:migration:run` na VM (ou via CI)
- [ ] Verificar tabelas: `npm run db:check:legal`
- [ ] Feature flag `LEGAL_ACCEPTANCE_V2_ENABLED=false` (manter off até validar)
- [ ] Quando pronto para ativar: setar `true` no `.env` da VM e `LEGAL_ACCEPTANCE_V2_ENABLED=true` no Vercel
- [ ] Verificar `/central-de-privacidade` retorna protocolo real após deploy

---

## 8. Rollback

| Item | Rollback |
|---|---|
| Migration `1746970000000` | `npm run typeorm -- migration:revert` (down() executa DROP INDEX/COLUMN seguros) |
| `LEGAL_ACCEPTANCE_V2_ENABLED` | Setar `false` — efeito imediato sem deploy |
| `LegalModule` | Remover import do `AppModule` e `TenantModule` — sem afetar tabelas existentes |
| Frontend Central de Privacidade | `git revert` do commit — retorna ao comportamento anterior |

---

## 9. Invariantes Preservadas

- ✅ Auth (`/auth/login`, `/auth/refresh`) — não tocado
- ✅ Multi-tenant isolation — aceites e privacy requests filtrados por `tenant_id`
- ✅ Tenants existentes — nenhuma coluna obrigatória adicionada nas tabelas `tenants`/`funcionarios`
- ✅ Onboarding sem flag — fluxo idêntico ao anterior (campos opcionais)
- ✅ Payments — não tocado
- ✅ WebSocket — `console.log` removidos, comportamento mantido

---

*Gerado automaticamente em 2026-05-08. Commit recomendado: `feat(lgpd): correção cirúrgica LGPD — aceite, privacy requests, cookie consent, console.log`*
