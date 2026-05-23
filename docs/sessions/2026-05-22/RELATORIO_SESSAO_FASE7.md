# Relatório da Sessão — Fase 7/12 Onboarding Comercial e Leads

**Data:** 2026-05-22  
**Status:** ✅ Concluída  
**Testes:** 865 / 53 suites (era 844/52) — +21 testes, +1 suite

---

## Objetivo

Criar camada de lead comercial para capturar, acompanhar e converter novos cadastros de trial em clientes. Integrar com o fluxo existente de provisionamento sem quebrar nenhum comportamento atual.

---

## Documentação consultada

- `docs/onboarding/onboarding-v2-flow.md`
- `docs/onboarding/onboarding-v2-audit.md`
- `docs/onboarding/tenant-onboarding-refactor.md`
- `docs/legal/LGPD_COMPLIANCE_REPORT.md`
- `docs/legal/lgpd-hardening-audit.md`
- `docs/super-admin/super-admin-360.md`
- `docs/sessions/2026-05-22/RELATORIO_FASE6_VALIDACAO_PII.md`

---

## Diagnóstico inicial

### Como cadastro funcionava antes

`/primeiro-acesso` → `POST /registro` → `TenantProvisioningService.provisionTenant()` em transação ACID → retorna 201 com dados do tenant e status do e-mail.

### Dados capturados antes

`nomeEstabelecimento`, `nomeAdmin`, `emailAdmin`, `senhaAdmin`, `telefone`, `cnpj`, `plano`, `endereço`, `acceptedTerms`, `acceptedPrivacy`.

### Lacunas comerciais identificadas

- Nenhuma tabela/entidade de lead existia
- Nenhum status comercial separado do status operacional do tenant
- Nenhum campo de origem/source/campaign
- Abandono antes do cadastro não era capturado (permanece sem captura — scope fora desta fase)
- Super Admin via apenas `status=TRIAL` na listagem de tenants, sem histórico de contato/interesse

### Riscos LGPD antes

- Consentimento LGPD (quando ativo via feature flag) era salvo na tabela legal mas sem vinculação comercial
- Nenhum registro explícito de data/hora/versão de consentimento para fins de CRM

### Divergência documentada

`docs/onboarding/onboarding-v2-flow.md` menciona "Fase 8 — Auditoria e estabilização" no cabeçalho — diverge da numeração atual do projeto (estamos na Fase 7). Documento não foi alterado (mudança cosmética, não funcional).

---

## Arquivos criados/modificados

| Arquivo | Tipo | Justificativa |
|---------|------|---------------|
| `backend/src/modulos/commercial-lead/entities/commercial-lead.entity.ts` | Criado | Entidade TypeORM para leads comerciais |
| `backend/src/database/migrations/1748900000000-CreateCommercialLeads.ts` | Criado | Migration reversível — tabela + índices |
| `backend/src/modulos/commercial-lead/dto/create-commercial-lead.dto.ts` | Criado | DTO com validações da Fase 6 |
| `backend/src/modulos/commercial-lead/dto/update-lead-status.dto.ts` | Criado | DTO para atualizar status/nota |
| `backend/src/modulos/commercial-lead/dto/list-leads-query.dto.ts` | Criado | DTO de filtros com paginação |
| `backend/src/modulos/commercial-lead/commercial-lead.service.ts` | Criado | Service principal — criar, listar, mascarar, atualizar |
| `backend/src/modulos/commercial-lead/commercial-lead.controller.ts` | Criado | Controller SUPER_ADMIN only |
| `backend/src/modulos/commercial-lead/commercial-lead.module.ts` | Criado | Módulo NestJS + export |
| `backend/src/modulos/commercial-lead/tests/commercial-lead.service.spec.ts` | Criado | 21 testes unitários |
| `backend/src/app.module.ts` | Modificado | Registrar CommercialLeadModule |
| `backend/src/common/tenant/tenant.module.ts` | Modificado | Importar CommercialLeadModule |
| `backend/src/common/tenant/controllers/public-registration.controller.ts` | Modificado | Campos source/campaign + criar lead pós-commit |
| `frontend/src/services/superAdminLeadService.ts` | Criado | Service frontend para API de leads |
| `frontend/src/app/(protected)/super-admin/leads/page.tsx` | Criado | Página painel de leads |
| `docs/business/commercial-leads-onboarding.md` | Criado | Documentação técnica do módulo |

---

## Migrations

| Migration | Objetivo | Reversível |
|-----------|----------|------------|
| `1748900000000-CreateCommercialLeads` | Criar tabela `commercial_leads` + 7 índices | ✅ via `down()` |

---

## Endpoints adicionados

| Método | Rota | Proteção | Objetivo |
|--------|------|----------|---------|
| GET | `/super-admin/leads` | SUPER_ADMIN | Lista leads com filtros/paginação |
| GET | `/super-admin/leads/metrics` | SUPER_ADMIN | Métricas do painel |
| GET | `/super-admin/leads/:id` | SUPER_ADMIN | Detalhe completo do lead |
| PATCH | `/super-admin/leads/:id/status` | SUPER_ADMIN | Atualizar status, nota, motivo |

---

## Campos adicionados

| Campo | Onde | Obrigatório | Observação |
|-------|------|-------------|------------|
| `source` | `PublicRegistrationDto` | não | Canal de origem |
| `campaign` | `PublicRegistrationDto` | não | Nome da campanha |
| Todos os campos de `CommercialLead` | Tabela nova | ver entidade | Novos dados comerciais |

---

## Testes realizados

| Comando | Resultado |
|---------|-----------|
| `npx jest --testPathPattern=commercial-lead.service.spec --no-coverage` | ✅ 21/21 |
| `npx jest --no-coverage` | ✅ 865/865 (53 suites) |
| `npx tsc --noEmit` (backend) | ✅ 0 erros |
| `npx tsc --noEmit` (frontend) | ✅ 0 erros |

---

## Resultado final

| Critério | Status |
|----------|--------|
| Documentação e código atual lidos antes de alterar | ✅ |
| Divergências registradas | ✅ |
| Entidade/tabela de lead criada | ✅ |
| Migration reversível | ✅ |
| CPF/CNPJ/telefone/e-mail usam validação da Fase 6 | ✅ |
| Consentimento LGPD registrado com data/hora/versão | ✅ |
| Lead vinculado ao tenant/trial | ✅ |
| Super Admin consegue listar e filtrar leads | ✅ |
| Super Admin consegue atualizar status/notas | ✅ |
| Listagem mascara PII | ✅ |
| Logs não expõem PII completa | ✅ |
| Fluxo antigo de tenant/trial não quebra | ✅ |
| Demo interno não afetado | ✅ |
| Backend compila (tsc) | ✅ |
| Testes backend passam | ✅ 865/865 |
| Frontend tsc passa | ✅ |

---

## Segurança / LGPD aplicada

- Leads visíveis apenas para `SUPER_ADMIN` — guard em todos os endpoints
- Listagem mascara telefone com `maskPhoneLog()` e documento com `maskCpfLog()`/`maskCnpjLog()`
- Detalhe expõe dados completos mas sem logs de PII
- `lgpdConsent = false` → `BadRequestException` na API pública
- Lead criado via provisionamento usa aceite de termos do formulário como `lgpdConsent`
- Versão dos termos registrada como `lgpdConsentVersion`
- Nenhum endpoint público de listagem criado

---

## Riscos residuais

- Abandono do formulário antes do submit não é capturado (requereria JS beacon/analytics — fora do scope)
- `createFromProvisioning()` não bloqueia cadastro se falhar — lead pode não ser criado; pode ser registrado manualmente
- Notificação Super Admin para novo lead não foi implementada (o projeto não tem serviço de notificação para SUPER_ADMIN nativo; seria necessário criar infraestrutura adicional — risco baixo, melhoria futura)
- `source` e `campaign` são strings livres no DTO — sem enum definido ainda (permite flexibilidade)

---

## Próxima fase sugerida

**Fase 8/12 — Status Page Pública ou Painel Público de Incidentes**
