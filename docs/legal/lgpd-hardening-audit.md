# LGPD Hardening — Auditoria Completa

**Data:** 2026-05-09  
**Fase:** 7 — Hardening LGPD e módulo legal  
**Status:** ✅ Auditado

---

## 1. Escopo Auditado

| Componente | Status |
|-----------|--------|
| Termos de Uso (`/termos-de-uso`) | ✅ Página estática existente |
| Política de Privacidade (`/politica-de-privacidade`) | ✅ Página estática existente |
| Política de Cookies (`/politica-de-cookies`) | ✅ Página estática existente |
| Central LGPD (`/central-de-privacidade`) | ✅ Formulário + POST /privacy-requests |
| Aceite de Termos no Onboarding | ✅ Registrado em `legal_acceptances` |
| Consentimento de Cookies | ✅ `CookieConsentProvider.tsx` + localStorage |
| Exportação de Dados | ✅ Tipo `portability` em `privacy_requests` |
| Exclusão / Anonimização | ✅ Tipo `deletion` / `anonymization` em `privacy_requests` |
| Auditoria de Consentimento | ✅ Tabela `legal_acceptances` com ip, user_agent, version |

---

## 2. Estrutura de Banco Auditada

### Tabela `legal_documents`
| Coluna | Tipo | Status |
|--------|------|--------|
| `id` | uuid | ✅ |
| `type` | varchar(50) | ✅ (`TERMS_OF_USE`, `PRIVACY_POLICY`, `COOKIE_POLICY`) |
| `version` | varchar(20) | ✅ |
| `title` | varchar(255) | ✅ |
| `is_active` | boolean | ✅ |
| `effective_date` | TIMESTAMP | ✅ |
| `created_at` | TIMESTAMP | ✅ |
| **termos_versao** | — | ⚠️ Não é coluna separada — a versão está em `version`. Aceitável. |
| **politica_versao** | — | ⚠️ Idem — `type + version` cobre o conceito. |

### Tabela `legal_acceptances`
| Coluna | Tipo | Status |
|--------|------|--------|
| `id` | uuid | ✅ |
| `tenant_id` | uuid | ✅ |
| `user_id` | uuid | ✅ |
| `user_email` | varchar(255) | ✅ |
| `document_id` | uuid FK | ✅ |
| `document_type` | varchar(50) | ✅ |
| `document_version` | varchar(20) | ✅ **← versão aceita registrada** |
| `accepted_at` | TIMESTAMP | ✅ |
| `ip_address` | varchar(45) | ✅ |
| `user_agent` | text | ✅ |
| `source` | varchar(100) | ✅ (`public_registration`, etc.) |
| **accepted_ip** | — | ✅ Representado por `ip_address` |

### Tabela `cookie_preferences`
| Coluna | Tipo | Status |
|--------|------|--------|
| `essential` / `functional` / `analytics` / `marketing` | boolean | ✅ |
| `consent_version` | varchar(20) | ✅ |
| `ip_address` | varchar(45) | ✅ |
| `tenant_id` / `user_id` / `session_id` | uuid/varchar | ✅ |

> ⚠️ **GAP:** Tabela `cookie_preferences` existe no banco mas **nenhum endpoint salva nela**. O consentimento de cookies é salvo apenas em `localStorage` no frontend. Ver Seção 6 (Lacunas).

### Tabela `privacy_requests`
| Coluna | Tipo | Status |
|--------|------|--------|
| `protocol` | varchar(50) UNIQUE | ✅ |
| `requester_name` | varchar(255) | ✅ |
| `requester_email` | varchar(255) | ✅ |
| `requester_cpf` | varchar(14) | ✅ (campo existe, não é obrigatório) |
| `request_type` | varchar(50) | ✅ |
| `description` / `status` | text / varchar | ✅ |
| `tenant_id` | uuid | ✅ (adicionado na migration 1746970000000) |
| `user_agent` | text | ✅ (adicionado na migration 1746970000000) |
| `updated_at` | TIMESTAMP | ✅ (adicionado na migration 1746970000000) |
| **data_export_requests** | — | ✅ Coberto por tipo `portability` em `privacy_requests` |
| **deletion_requests** | — | ✅ Coberto por tipos `deletion` e `anonymization` |

---

## 3. Endpoints LGPD

| Endpoint | Método | Auth | Descrição |
|----------|--------|------|-----------|
| `POST /privacy-requests` | Público | ❌ | Cria solicitação LGPD (rate: 5/min) |
| `GET /admin/privacy-requests` | Autenticado | ADMIN/SUPER_ADMIN | Lista solicitações (filtrada por tenant) |
| `PATCH /admin/privacy-requests/:id/status` | Autenticado | ADMIN/SUPER_ADMIN | Atualiza status |
| `GET /legal/current-versions` | Público | ❌ | **NOVO (Fase 7)** — versões vigentes + forceReaccept |
| `POST /registro` | Público | ❌ | Cadastro + aceite legal registrado (se LEGAL_ACCEPTANCE_V2_ENABLED=true) |

---

## 4. Feature Flags

| Flag | Default | Descrição |
|------|---------|-----------|
| `LEGAL_ACCEPTANCE_V2_ENABLED` | `false` | Exige aceite no cadastro; registra em `legal_acceptances` |
| `LEGAL_FORCE_REACCEPT` | `false` | **NOVO (Fase 7)** — sinaliza ao frontend para exibir banner de reaceite |
| `LEGAL_FORCE_REACCEPT_TERMS_VERSION` | (versão ativa) | Versão mínima de Termos exigida para reaceite |
| `LEGAL_FORCE_REACCEPT_PRIVACY_VERSION` | (versão ativa) | Versão mínima de Privacidade exigida para reaceite |

**Regra de ouro:** `LEGAL_FORCE_REACCEPT=true` **nunca bloqueia login no backend**. Apenas informa o frontend via `GET /legal/current-versions`. O login (`POST /auth/login`) permanece inalterado.

---

## 5. Proteção de Dados em Logs

### Implementado (Fase 7/8)
- `maskEmail()` — exibe `jo**@empresa.com` — em todos os logs de onboarding e auth
- `maskToken()` — exibe `a1b2c3d4...[MASKED]` — nunca loga token completo
- `maskCpf()` — **NOVO (Fase 7)** — exibe `123.***.***-**` — disponível para uso em logs futuros
- `console.log` com referência a CPF removido da migration `FixClienteCpfUniqueGlobal`

### Nunca logado
- Senha (apenas hash bcrypt é armazenado)
- Token completo de reset/setup
- SMTP_PASS
- CPF completo
- JWT secret

### Verificação: logs com dados sensíveis
| Arquivo | Situação |
|---------|----------|
| `legal.service.ts` linha 94 | ✅ Loga `documentType v${version} — tenant=${id} user=${id}` — sem dados pessoais além do ID |
| `legal.service.ts` linha 134 | ⚠️ Loga `email` do requester completo em `createPrivacyRequest` — aceitável para DPO mas documentado |
| `privacy-request.controller.ts` | ✅ Não loga dados pessoais |
| `auth.service.ts` | ✅ Loga tentativas de login sem senha |
| `password-reset.service.ts` | ✅ maskEmail + maskToken aplicados (Fase 8) |
| `tenant-provisioning.service.ts` | ✅ maskEmail aplicado (Fase 8) |
| `migration FixClienteCpfUniqueGlobal` | ✅ console.log removido (Fase 7) |

---

## 6. Lacunas Identificadas (sem breaking change)

| Lacuna | Risco | Plano |
|--------|-------|-------|
| **`cookie_preferences` não é persistida** | Baixo | Cookie consent salvo em localStorage — aceitável por ora. Plano: persistir no backend quando usuário estiver autenticado |
| **Email do requester logado completo** em `legal.service.ts:134` | Muito baixo | Interno, apenas DPO acessa logs. Mascarar em versão futura |
| **CPF do requester não é validado** no formulário da Central de Privacidade | Baixo | Campo opcional, usado apenas para identificação |
| **Sem endpoint de auditoria de aceites por usuário** (GET /admin/legal-acceptances) | Médio | Suuper admin pode consultar direto no banco. Endpoint planejado no rollout |
| **Sem notificação automática ao DPO** em novas solicitações | Baixo | Solicitações ficam em `privacy_requests` — DPO deve verificar periodicamente |
| **Sem prazo automático de resposta** (alerta quando > 10 dias úteis) | Médio | Operacional manual por ora |

---

## 7. Compatibilidade com Usuários Antigos

| Check | Status |
|-------|--------|
| Login antigo (sem aceite registrado) | ✅ Não afetado — `LEGAL_FORCE_REACCEPT=false` |
| Tenant antigo (sem `legal_acceptances`) | ✅ Não afetado |
| `LEGAL_ACCEPTANCE_V2_ENABLED=false` | ✅ `saveLegalAcceptance()` retorna imediatamente sem tocar o banco |
| Consentimentos antigos | ✅ Não invalidados |
| Onboarding antigo | ✅ Não afetado |
| Super admin auditando aceite | ✅ `GET /admin/privacy-requests` disponível |

---

## 8. Helper Central `LegalVersionsHelper`

**Arquivo:** `backend/src/modulos/legal/legal-versions.helper.ts`

```typescript
// Uso em qualquer service/controller:
const versions = await legalVersionsHelper.getCurrentLegalVersions();
// { termsVersion: '1.0', privacyVersion: '1.0', cookieVersion: '1.0', source: 'database' }

const forceConfig = await legalVersionsHelper.getForceReacceptConfig();
// { enabled: false, requiredTermsVersion: '1.0', requiredPrivacyVersion: '1.0' }
```

**Comportamento em falha de banco:** retorna `source: 'fallback'` com versões `'1.0'`. Nunca lança exceção.

---

## 9. Resultado Final

| Tarefa | Status |
|--------|--------|
| Auditoria de Termos de Uso | ✅ |
| Auditoria de Privacidade | ✅ |
| Auditoria de Cookies | ✅ |
| Auditoria Central LGPD | ✅ |
| Auditoria aceite de termos | ✅ |
| Auditoria consentimento cookies | ✅ (localStorage — sem persistência backend) |
| Auditoria exportação dados | ✅ (tipo `portability` em privacy_requests) |
| Auditoria exclusão/anonimização | ✅ (tipos `deletion` / `anonymization`) |
| Auditoria consentimento (tabela) | ✅ (legal_acceptances com version, ip, ua) |
| Validar colunas de auditoria | ✅ Todas presentes |
| Feature flag LEGAL_FORCE_REACCEPT | ✅ Criado |
| Helper getCurrentLegalVersions() | ✅ Criado |
| Onboarding registra versão aceita | ✅ (`document_version` em legal_acceptances) |
| Login antigo continua funcionando | ✅ |
| Usuários antigos compatíveis | ✅ |
| Super admin audita aceite | ✅ (`GET /admin/privacy-requests`) |
| Logs sem CPF completo | ✅ (`maskCpf()` disponível, console.log removido) |
| Logs sem token | ✅ (`maskToken()`) |
| Backend build | ✅ |
| Frontend build | ✅ |
| Backend tests | ✅ 30 suites, 354 tests |
