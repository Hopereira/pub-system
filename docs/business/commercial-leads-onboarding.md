# Leads Comerciais e Onboarding — Pub System

**Criado:** 2026-05-22  
**Fase:** 7/12 — Onboarding Comercial e Lead Mais Completo  
**Status:** ✅ Implementado

---

## Visão Geral

O módulo de leads comerciais captura dados de interesse comercial no momento do cadastro público de um novo tenant (trial). Os leads são visíveis exclusivamente para SUPER_ADMIN e servem para acompanhar a jornada de conversão: cadastro → trial → cliente convertido.

---

## Entidade: `CommercialLead`

Tabela: `commercial_leads`

| Campo | Tipo | Obrigatório | Observação |
|-------|------|-------------|------------|
| `id` | UUID | sim | PK auto-gerada |
| `tenant_id` | UUID | não | Preenchido após provisionamento |
| `responsible_name` | VARCHAR(255) | sim | Nome do responsável |
| `business_name` | VARCHAR(255) | sim | Nome do estabelecimento |
| `email` | VARCHAR(255) | sim | Normalizado para lowercase |
| `phone` | VARCHAR(20) | sim | Normalizado para apenas dígitos |
| `document` | VARCHAR(20) | não | CPF ou CNPJ — dígitos apenas |
| `city` | VARCHAR(100) | não | Cidade do estabelecimento |
| `state` | VARCHAR(2) | não | UF (2 letras) |
| `plan_interest` | ENUM | não | FREE / BASIC / PRO / ENTERPRISE |
| `source` | VARCHAR(100) | não | Canal de origem (ex: google, instagram) |
| `campaign` | VARCHAR(100) | não | Nome da campanha |
| `status` | ENUM | sim | Ver tabela de status abaixo |
| `lost_reason` | VARCHAR(500) | não | Motivo de perda (quando status=lost) |
| `notes` | TEXT | não | Observações internas do Super Admin |
| `lgpd_consent` | BOOLEAN | sim | Consentimento explícito LGPD |
| `lgpd_consent_at` | TIMESTAMPTZ | não | Data/hora do consentimento |
| `lgpd_consent_version` | VARCHAR(20) | não | Versão dos termos aceitos |
| `last_contact_at` | TIMESTAMPTZ | não | Último contato pelo Super Admin |
| `converted_at` | TIMESTAMPTZ | não | Data de conversão |
| `created_at` | TIMESTAMPTZ | sim | Auto |
| `updated_at` | TIMESTAMPTZ | sim | Auto |

### Status do Lead

| Status | Descrição |
|--------|-----------|
| `new` | Lead recém-capturado, sem contato |
| `contacted` | Super Admin entrou em contato |
| `qualified` | Lead demonstrou interesse real |
| `trial_started` | Trial foi provisionado (status automático) |
| `converted` | Convertido em cliente pagante |
| `lost` | Lead perdido (motivo registrável) |
| `invalid` | Dados inválidos ou lead falso |

---

## Fluxo de Criação

```
[Usuário]             [Frontend]             [Backend]
    |                     |                      |
    |-- Preenche form ---> |                      |
    |                     |-- POST /registro ---> |
    |                     |                      |-- TenantProvisioningService.provisionTenant()
    |                     |                      |   ACID: Tenant + Empresa + Ambientes + Mesas + Admin
    |                     |                      |-- COMMIT
    |                     |                      |
    |                     |                      |-- [pós-commit, não bloqueia]
    |                     |                      |   CommercialLeadService.createFromProvisioning()
    |                     |                      |   → lead.status = 'trial_started'
    |                     |                      |   → lead.tenant_id = tenant.id
    |                     |                      |
    |                     |<-- 201 sucesso -------|
```

**Comportamento de erro no lead:** Se `createFromProvisioning()` falhar, apenas um `warn` é logado. O cadastro do tenant **não é revertido**. O lead pode ser criado manualmente pelo Super Admin se necessário.

### Deduplicação

Se já existir um lead com o mesmo e-mail criado nos últimos 30 minutos, o service atualiza o lead existente (vincula o `tenantId` e muda status para `trial_started`) ao invés de criar duplicata.

---

## Campos Capturados no Cadastro Público

Campos adicionados ao `PublicRegistrationDto` (todos opcionais):
- `source` — canal de origem
- `campaign` — nome da campanha

Campos já existentes reutilizados para o lead:
- `nomeAdmin` → `responsibleName`
- `nomeEstabelecimento` → `businessName`
- `emailAdmin` → `email`
- `telefone` → `phone`
- `cnpj` → `document`
- `cidade` → `city`
- `estado` → `state`
- `plano` → `planInterest`
- `acceptedTerms` / `acceptedPrivacy` → `lgpdConsent`

---

## API (SUPER_ADMIN only)

| Método | Rota | Descrição |
|--------|------|-----------|
| GET | `/super-admin/leads` | Lista leads com filtros e paginação |
| GET | `/super-admin/leads/metrics` | Métricas do painel de leads |
| GET | `/super-admin/leads/:id` | Detalhe completo de um lead |
| PATCH | `/super-admin/leads/:id/status` | Atualiza status/nota/motivo de perda |

### Query params de listagem

| Param | Tipo | Exemplo |
|-------|------|---------|
| `status` | LeadStatus | `new`, `contacted`, etc. |
| `planInterest` | LeadPlanInterest | `PRO` |
| `source` | string | `instagram` |
| `search` | string | nome, email ou estabelecimento |
| `from` | ISO date | `2026-01-01` |
| `to` | ISO date | `2026-12-31` |
| `page` | number | 1 |
| `limit` | number | 20 (máx 100) |

---

## Segurança e LGPD

- Leads visíveis **apenas para SUPER_ADMIN** — guard `checkSuperAdmin()` em todos os endpoints.
- Listagem mascara `phone` e `document` (CPF/CNPJ) — nunca expostos em texto completo.
- Detalhe expõe dados completos (necessário para contato comercial) mas **nunca loga** PII completa.
- Logs usam `maskPhoneLog()`, `maskCpfLog()`, `maskCnpjLog()` da Fase 6.
- Consentimento LGPD registrado com data/hora e versão.
- `lgpdConsent = false` → `BadRequestException` (não cria lead sem consentimento via API pública).
- Lead criado via provisionamento usa `lgpdConsent` derivado do aceite de termos do formulário.

---

## Frontend Super Admin

Página: `/super-admin/leads`

### Funcionalidades
- Cards de métricas: Total, Novos (7d), Trial Iniciado, Sem contato (3d), Convertidos, Perdidos
- Tabela com paginação (20/página)
- Filtros: status, plano de interesse, busca por texto
- Detalhe em modal: dados completos, tenant vinculado, LGPD, histórico
- Ações no detalhe: atualizar status, adicionar nota, registrar motivo de perda

---

## Compatibilidade

- Tenants existentes **não são afetados** — nenhuma migration altera tabelas existentes.
- `CommercialLeadModule` é importado no `AppModule` e no `TenantModule` (para uso no `PublicRegistrationController`).
- `autoLoadEntities: true` carrega a entidade automaticamente.
- A falha na criação do lead não reverte o provisionamento do tenant.

---

## Migration

`1748900000000-CreateCommercialLeads` — reversível via `down()`.

Índices criados:
- `idx_commercial_leads_tenant_id`
- `idx_commercial_leads_email`
- `idx_commercial_leads_phone`
- `idx_commercial_leads_plan_interest`
- `idx_commercial_leads_source`
- `idx_commercial_leads_status`
- `idx_commercial_leads_status_created_at` (composto — filtro principal do painel)
