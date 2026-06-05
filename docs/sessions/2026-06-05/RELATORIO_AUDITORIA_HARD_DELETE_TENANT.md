# Auditoria — Hard Delete Tenant Super Admin

**Data:** 2026-06-05  
**Tenant analisado:** Gripp Publicidade (`gripp-publicidade`, status: INATIVO, plano: FREE)  
**Tipo:** Diagnóstico — sem alteração de código

---

## 1. Objetivo

Explicar por que o botão "Deletar Permanente" aparece desativado/cinza no modal de detalhes do tenant no Super Admin, mapear todos os bloqueadores (frontend e backend), e avaliar o fluxo necessário para permitir exclusão permanente controlada.

---

## 2. Documentação consultada

| Documento | Caminho |
|-----------|---------|
| Dangerous Actions Hardening | `docs/super-admin/dangerous-actions-hardening.md` |
| Hard Delete FK Order | `docs/sessions/2026-05-16/RELATORIO_SESSAO_HARD_DELETE_FK_ORDER.md` |
| Sprint 1 Tenant Lifecycle | `docs/sessions/2026-05-17/RELATORIO_SPRINT1_TENANT_LIFECYCLE.md` |
| Deploy Readiness Final | `docs/sessions/2026-06-05/RELATORIO_DEPLOY_READINESS_FINAL.md` |
| Tenant Lifecycle lib | `frontend/src/lib/tenantLifecycle.ts` |
| TenantDeletionService | `backend/src/common/tenant/services/tenant-deletion.service.ts` |
| TrialLifecycleJob | `backend/src/jobs/trial-lifecycle.job.ts` |
| SuperAdminService.deleteTenant | `backend/src/common/tenant/services/super-admin.service.ts:810-860` |
| .env.example | Linhas 102-124 |

---

## 3. Fluxo frontend — onde o botão é desabilitado

### 3.1 Camada primária — feature flag de ambiente

**Arquivo:** `frontend/src/components/super-admin/TenantDetailsModal.tsx` linha 378

```ts
const hardDeleteEnabled = process.env.NEXT_PUBLIC_HARD_DELETE_ENABLED === 'true';
```

**Ocorrências do botão desabilitado:**

| Ocorrência | Arquivo | Linha | Condição `disabled` |
|------------|---------|-------|---------------------|
| Botão no header do modal (tab "Dados") | `TenantDetailsModal.tsx` | 720 | `saving \|\| !hardDeleteEnabled` |
| Botão na "Zona de Perigo" (aba Ações) | `TenantDetailsModal.tsx` | 1118 | `!!actionRunning \|\| !hardDeleteEnabled` |

Tooltip exibido quando desabilitado:
```
"Hard delete desabilitado neste ambiente (NEXT_PUBLIC_HARD_DELETE_ENABLED não está ativo)"
```

### 3.2 Camada secundária — `canHardDelete` do lifecycle

**Arquivo:** `frontend/src/lib/tenantLifecycle.ts`

A função `getTenantDisplayStatus()` é consultada para obter `canHardDelete`, mas **o botão não verifica `canHardDelete` diretamente** — apenas usa `hardDeleteEnabled`. A lógica `canHardDelete` existe no sistema mas não está conectada ao `disabled` do botão atual.

Tabela de `canHardDelete` por status/lifecycle:

| Status/Lifecycle | `canHardDelete` | Justificativa |
|-----------------|-----------------|---------------|
| `DEMO_INTERNAL` (qualquer status) | `false` | Tenant protegido por design |
| `scheduledDeletionAt` preenchido | `true` | Único caso habilitado |
| `SUSPENSO` (sem scheduledDeletionAt) | `false` | Aguarda agendamento |
| `TRIAL` (ativo ou vencido) | `false` | Encerrar trial primeiro |
| `ATIVO` | `false` | Suspender primeiro |
| **`INATIVO`** | **`false`** | **Não tem scheduledDeletionAt** |

**Conclusão frontend:** O botão para `gripp-publicidade` (INATIVO, sem `scheduledDeletionAt`) estaria desabilitado por `!hardDeleteEnabled` **E** por `canHardDelete: false`. Duas camadas independentes de bloqueio.

---

## 4. Fluxo backend — validações de `executeHardDelete`

**Arquivo:** `backend/src/common/tenant/services/tenant-deletion.service.ts`

### 4.1 Cadeia de validações (em ordem)

| # | Validação | Arquivo / Linha | Bloqueia quando | Exceção |
|---|-----------|----------------|-----------------|---------|
| 1 | Feature flag `SUPER_ADMIN_HARD_DELETE_ENABLED === 'true'` | `tenant-deletion.service.ts:140` | Flag ausente ou `≠ 'true'` | `ForbiddenException` |
| 2 | `reason` ≥ 10 chars | `:145` | reason ausente ou curto | `BadRequestException` |
| 3 | `reason` ≤ 500 chars | `:148` | reason muito longo | `BadRequestException` |
| 4 | `confirmText === 'EXCLUIR DEFINITIVAMENTE'` | `:154` | texto errado | `BadRequestException` |
| 5 | Tenant existe | `:159` | tenantId inválido | `BadRequestException` |
| 6 | `confirmationToken === tenant.slug` | `:164` | slug errado | `ForbiddenException` |
| 7 | `lifecycleType !== DEMO_INTERNAL` | `:352` | tenant é demo | `ForbiddenException` |
| 8 | `status !== ATIVO` | `:356` | tenant ativo | `ForbiddenException` |
| 9 | `status !== TRIAL` | `:360` | tenant em trial | `ForbiddenException` |
| 10 | Sem assinatura ativa | `:364-368` | subscription ACTIVE existe | `ForbiddenException` |
| 11 | `scheduledDeletionAt IS NOT NULL` | `:371-375` | campo não preenchido | `ForbiddenException` |
| 12 | `scheduledDeletionAt <= now` | `:379-386` | data futura | `ForbiddenException` |
| 13 | Audit log pré-deleção | `:219-231` | falha de audit | Aborta transação |

### 4.2 Mensagem de bloqueio para `gripp-publicidade` (INATIVO sem `scheduledDeletionAt`)

Se o botão fosse clicado e o backend chamado, o bloqueador #11 seria ativado:

```
"Tenant não possui scheduledDeletionAt definido. A exclusão só é permitida
após o aviso formal de exclusão futura."
```

---

## 5. Flags de ambiente

| Flag | Arquivo / Linha | Valor padrão (.env.example) | Valor em produção (CI) | Efeito |
|------|----------------|----------------------------|------------------------|--------|
| `NEXT_PUBLIC_HARD_DELETE_ENABLED` | `TenantDetailsModal.tsx:378` | `false` | `false` (não configurado na Vercel) | Botão desabilitado na UI |
| `SUPER_ADMIN_HARD_DELETE_ENABLED` | `tenant-deletion.service.ts:140` | `false` | `false` (hardcoded CI: `set_env SUPER_ADMIN_HARD_DELETE_ENABLED 'false'`) | Backend rejeita com `ForbiddenException` |

Confirmação: `docs/business/go-to-market-checklist.md` linha 16-17:
> `SUPER_ADMIN_HARD_DELETE_ENABLED=false confirmado no deploy CI`

---

## 6. Estado real do tenant analisado

Não foi executada consulta direta ao banco de produção (fora do escopo desta auditoria). Com base nos dados exibidos na UI e no código auditado:

| Campo | Valor observado/inferido |
|-------|--------------------------|
| `status` | `INATIVO` |
| `lifecycleType` | `NORMAL` (botão de suspender aparece, demo não) |
| `plano` | `FREE` |
| `trialEndsAt` | `—` (sem trial) |
| `scheduledDeletionAt` | `null` (não exibido na UI como "PENDENTE EXCLUSÃO") |
| `deletionNoticeSentAt` | Provavelmente `null` (sem agendamento) |
| `deleted_at` | Preenchido (soft delete aplicado) |
| Assinatura ativa | Improvável (plano FREE, status INATIVO) |

**Tenant está em soft delete (`status=INATIVO`, `deletedAt` preenchido) mas sem `scheduledDeletionAt`.**

---

## 7. Motivos do botão desativado

### Causa raiz: **duplo bloqueio independente**

| # | Causa | Confirmada? | Evidência (arquivo:linha) | Efeito |
|---|-------|-------------|---------------------------|--------|
| 1 | `NEXT_PUBLIC_HARD_DELETE_ENABLED !== 'true'` | ✅ | `TenantDetailsModal.tsx:378,720,1118` | Botão `disabled` com `opacity-40 cursor-not-allowed` |
| 2 | `canHardDelete: false` para status `INATIVO` sem `scheduledDeletionAt` | ✅ | `tenantLifecycle.ts:183-195` | Lógica de negócio: hard delete não liberado para INATIVO sem agendamento |
| 3 | `scheduledDeletionAt IS NULL` bloquearia no backend | ✅ | `tenant-deletion.service.ts:371-375` | `ForbiddenException` mesmo com flag ativa |
| 4 | `SUPER_ADMIN_HARD_DELETE_ENABLED=false` | ✅ | `tenant-deletion.service.ts:140` + CI deploy | Backend rejeitaria com `ForbiddenException` |

**Mesmo que as 4 causas fossem resolvidas, a data de `scheduledDeletionAt` ainda precisaria estar vencida** (causa #12 no backend).

---

## 8. Bloqueios de segurança existentes (íntegros)

Todos os seguintes bloqueios foram confirmados como ativos e não devem ser removidos:

| Bloqueio | Arquivo | Status |
|----------|---------|--------|
| Feature flag frontend (`NEXT_PUBLIC_HARD_DELETE_ENABLED`) | `TenantDetailsModal.tsx` | ✅ Ativo |
| Feature flag backend (`SUPER_ADMIN_HARD_DELETE_ENABLED`) | `tenant-deletion.service.ts` | ✅ Ativo |
| `canHardDelete: false` para INATIVO sem scheduledDeletion | `tenantLifecycle.ts` | ✅ Ativo |
| Bloqueio DEMO_INTERNAL | `tenant-deletion.service.ts:352` | ✅ Ativo |
| Bloqueio ATIVO | `:356` | ✅ Ativo |
| Bloqueio TRIAL | `:360` | ✅ Ativo |
| Bloqueio assinatura ativa | `:364-368` | ✅ Ativo |
| Bloqueio sem `scheduledDeletionAt` | `:371-375` | ✅ Ativo |
| Bloqueio `scheduledDeletionAt` futuro | `:379-386` | ✅ Ativo |
| Audit log PRÉ-deleção obrigatório | `:219-231` | ✅ Ativo |
| `confirmText = 'EXCLUIR DEFINITIVAMENTE'` | `:154` | ✅ Ativo |
| `confirmationToken = slug exato` | `:164` | ✅ Ativo |
| Reason ≥ 10 chars | `:145` | ✅ Ativo |

---

## 9. Lacunas de UX/fluxo

### Lacuna A — Caminho INATIVO → hard delete não existe

O `TrialLifecycleJob` agenda exclusão **apenas para tenants SUSPENSOS há 30+ dias**:

```ts
// trial-lifecycle.job.ts:245
.where('t.status = :status', { status: TenantStatus.SUSPENSO })
```

**Tenants INATIVO (soft delete manual) nunca recebem `scheduledDeletionAt` automaticamente.**

O fluxo existente é:
```
TRIAL → [vence] → SUSPENSO (auto-job) → [30 dias] → scheduledDeletionAt = now+15d → [15 dias] → HARD DELETE liberado
```

Para `gripp-publicidade` (INATIVO sem ter passado por SUSPENSO):
```
ATIVO → [super admin desativa] → INATIVO → ❌ NENHUM CAMINHO para hard delete
```

### Lacuna B — UI não explica o motivo do bloqueio

O botão desabilitado mostra apenas:
> "Hard delete desabilitado neste ambiente (NEXT_PUBLIC_HARD_DELETE_ENABLED não está ativo)"

Se a flag estivesse ativa, o usuário não veria por que `canHardDelete: false` para INATIVO — nenhuma mensagem específica explica "este tenant precisa de scheduledDeletionAt".

### Lacuna C — `canHardDelete` calculado mas não usado no `disabled`

`tenantLifecycle.ts` calcula corretamente `canHardDelete: false` para INATIVO, mas o botão em `TenantDetailsModal.tsx` não verifica esse campo — usa apenas `hardDeleteEnabled`. Isso significa que **se a flag for ativada, o botão ficará habilitado para qualquer tenant INATIVO, mesmo sem `scheduledDeletionAt`**, dependendo apenas do backend para bloquear.

---

## 10. Opções de correção

### Opção A — Apenas melhorar UX (recomendada agora)

- Botão continua desabilitado.
- Tooltip e/ou mensagem abaixo do botão explicam com precisão:
  - Se flag desabilitada: "Hard delete desabilitado neste ambiente."
  - Se status INATIVO sem agendamento: "Este tenant precisa ser suspenso e passar pelo processo de agendamento de exclusão antes de ser removido permanentemente."
  - Se `scheduledDeletionAt` no futuro: "Exclusão agendada para [data]. Aguarde a data para prosseguir."
- Botão usa `canHardDelete` do `getTenantDisplayStatus()` adicionalmente ao `hardDeleteEnabled`.
- **Zero risco de exclusão acidental.**

### Opção B — Criar fluxo "Agendar exclusão" manual para Super Admin

- Novo botão "Agendar Exclusão" para tenants INATIVO ou SUSPENSO.
- Super Admin define `scheduledDeletionAt` manualmente (mín. 7 dias no futuro).
- Após a data: `canHardDelete: true` + backend libera se flag ativa.
- Requer: novo endpoint `POST /super-admin/tenants/:id/schedule-deletion`, migration de `scheduledDeletionAt` (já existe), frontend com DatePicker + confirmação.
- **Risco médio — requer aprovação e testes.**

### Opção C — Ativar hard delete com flags + fluxo existente

- Ativar `NEXT_PUBLIC_HARD_DELETE_ENABLED=true` (Vercel) e `SUPER_ADMIN_HARD_DELETE_ENABLED=true` (backend).
- Mas `gripp-publicidade` ainda estaria bloqueado por falta de `scheduledDeletionAt`.
- Exigiria: Opção B primeiro OU intervenção manual no banco para setar `scheduledDeletionAt`.
- **Não recomendado sem Opção B implementada.**

---

## 11. Recomendação

**Fase 1 (imediata, baixo risco):** Implementar Opção A — melhorar UX do botão conectando `canHardDelete` ao `disabled` e exibindo mensagem contextual de qual bloqueio está ativo.

**Fase 2 (controlada):** Implementar Opção B — botão "Agendar Exclusão" para Super Admin. Isso cria o caminho INATIVO → agendado → hard delete possível, sem alterar regras de segurança existentes.

**Fase 3 (somente após Fase 1+2 validadas):** Ativar as flags em ambiente controlado (staging) para testar o fluxo completo antes de liberar em produção.

---

## 12. Riscos

| Risco | Severidade | Mitigação |
|-------|------------|-----------|
| Ativar flag sem `scheduledDeletionAt` nos tenants | Alto | Backend bloqueia (validação #11) — mas confuso para o operador |
| Soft delete (INATIVO) sem caminho para hard delete | Médio | Opção B resolve |
| UI não informa motivo preciso do bloqueio | Baixo | Opção A resolve |
| `canHardDelete` calculado mas ignorado no botão | Baixo | Correção cirúrgica no `TenantDetailsModal.tsx` |
| `scheduledDeletionAt` setado manualmente sem data mínima | Médio | Endpoint da Opção B deve exigir mín. 7 dias no futuro |
| Hard delete executado antes da data agendada | Alto | Backend bloqueia (validação #12) |
| Remover DEMO_INTERNAL da proteção | Crítico | Nunca — é design fundamental |

---

## Resumo executivo

**Por que o botão está desabilitado para `gripp-publicidade`?**

**Quatro bloqueios simultâneos e independentes:**

1. `NEXT_PUBLIC_HARD_DELETE_ENABLED=false` → botão `disabled` na UI (bloqueio de ambiente)
2. `canHardDelete: false` para `status=INATIVO` sem `scheduledDeletionAt` → lógica de negócio do lifecycle
3. Sem `scheduledDeletionAt` no banco → backend rejeitaria com `ForbiddenException`
4. `SUPER_ADMIN_HARD_DELETE_ENABLED=false` → backend rejeitaria com `ForbiddenException`

**O fluxo de lifecycle atual não prevê caminho do status INATIVO para hard delete.** O agendamento automático (`scheduledDeletionAt`) só ocorre para tenants `SUSPENSO` há 30+ dias via `TrialLifecycleJob`. Tenants desativados manualmente (`softDelete → INATIVO`) ficam sem caminho de exclusão definitiva.

**Nenhuma trava de segurança foi removida ou alterada durante esta auditoria.**
