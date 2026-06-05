# Correção — Fluxo de Hard Delete Tenant

**Data:** 2026-06-05  
**Tipo:** Implementação — Opções A + B aprovadas

---

## 1. Problema

Tenant `INATIVO` por soft delete manual (`gripp-publicidade` e similares) não tinha caminho para
`scheduledDeletionAt`, portanto **nunca ficava elegível ao hard delete**. O botão "Deletar Permanente"
aparecia cinza sem mensagem explicativa, o que impossibilitava qualquer ação ou diagnóstico pelo Super Admin.

---

## 2. Causa raiz

Dois problemas independentes:

**A — Lacuna de lifecycle:**  
O `TrialLifecycleJob.scheduleDeletionForLongSuspended()` só agenda exclusão para tenants
`status=SUSPENSO` há 30+ dias. Tenants desativados manualmente (`deleteTenant()` → `status=INATIVO`)
nunca recebiam `scheduledDeletionAt` automaticamente.

**B — Lacuna de UX:**  
O botão "Deletar Permanente" usava apenas `NEXT_PUBLIC_HARD_DELETE_ENABLED` no `disabled` e não
consultava `canHardDelete` do `tenantLifecycle.ts`, nem exibia qual era o bloqueio específico.

---

## 3. Correção implementada

### Opção A — UX contextual do botão "Deletar Permanente"

- `getHardDeleteBlockReason()` calcula o motivo exato do bloqueio, em ordem:
  1. Flag de ambiente desabilitada
  2. `canHardDelete: false` do lifecycle (DEMO, ATIVO, TRIAL, sem `scheduledDeletionAt`, data futura)
- `isHardDeleteEnabled = !blockReason && !saving` — conecta `canHardDelete` ao `disabled`
- Tooltip do botão exibe o motivo contextual (não mais apenas "flag não ativa")
- Subtexto abaixo do botão na Zona de Perigo exibe o bloqueio ativo

### Opção B — Botão "Agendar Exclusão"

- Aparece para tenants `INATIVO` ou `SUSPENSO` **sem** `scheduledDeletionAt` e não-DEMO
- Modal de confirmação com aviso claro: "NENHUM dado será apagado agora"
- Define `scheduledDeletionAt = now + 15 dias` e `deletionNoticeSentAt = now`
- Após sucesso: recarrega dados do modal e atualiza listagem
- Informação de data agendada exibida na Zona de Perigo

### Método legado marcado

`SuperAdminService.hardDeleteTenant()` foi marcado como `@deprecated` com comentário explicativo —
não é chamado pelo controller atual, que usa `TenantDeletionService.executeHardDelete()`.

---

## 4. Arquivos alterados

| Arquivo | Alteração |
|---------|-----------|
| `backend/src/common/tenant/services/super-admin.service.ts` | Adicionado `scheduleTenantDeletion()`. Método `hardDeleteTenant()` marcado `@deprecated`. |
| `backend/src/common/tenant/controllers/super-admin.controller.ts` | Adicionado endpoint `POST /super-admin/tenants/:id/schedule-deletion` |
| `backend/src/common/tenant/tests/schedule-tenant-deletion.spec.ts` | **Novo** — 23 testes para `scheduleTenantDeletion` e verificação das proteções do hard delete |
| `frontend/src/services/superAdminService.ts` | Adicionado interface `ScheduleDeletionResult` e método `scheduleTenantDeletion()` |
| `frontend/src/components/super-admin/TenantDetailsModal.tsx` | UX contextual, `canHardDelete` conectado ao `disabled`, botão "Agendar Exclusão", badge de data agendada |

---

## 5. Novo endpoint

```
POST /super-admin/tenants/:id/schedule-deletion
```

**Payload:**
```json
{
  "reason": "Motivo com mínimo 10 caracteres",
  "daysUntilDeletion": 15
}
```

**Validações:**
- Apenas `SUPER_ADMIN`
- Bloqueia `DEMO_INTERNAL` → `ForbiddenException`
- Bloqueia `ATIVO` → `BadRequestException`
- Bloqueia `TRIAL` → `BadRequestException`
- Permite `INATIVO` e `SUSPENSO`
- `reason` ≥ 10 chars
- `daysUntilDeletion` clamped entre 1 e 90 (padrão 15)
- **NÃO deleta dados**
- Grava `scheduledDeletionAt` e `deletionNoticeSentAt`
- Audit log `TENANT_UPDATED`
- Timeline event `severity: critical`

---

## 6. Estados da UI após correção

| Estado do tenant | Botão "Agendar Exclusão" | Botão "Deletar Permanente" |
|-----------------|--------------------------|---------------------------|
| ATIVO | Oculto | `disabled` — "Tenant está ATIVO — desative ou suspenda primeiro" |
| TRIAL | Oculto | `disabled` — "Tenant está em TRIAL — encerre o trial primeiro" |
| SUSPENSO sem scheduledDeletionAt | **Visível** | `disabled` — "Exclusão não foi agendada" |
| INATIVO sem scheduledDeletionAt | **Visível** | `disabled` — "Exclusão não foi agendada" |
| scheduledDeletionAt futuro | Oculto | `disabled` — "Aguardando data agendada: dd/mm/yyyy" |
| scheduledDeletionAt vencido + flag off | Oculto | `disabled` — "Hard delete desabilitado neste ambiente" |
| scheduledDeletionAt vencido + flag on | Oculto | **Habilitado** — fluxo de confirmação forte |
| DEMO_INTERNAL | Oculto | `disabled` — "DEMO_INTERNAL — protegido" |

---

## 7. Testes

| Validação | Resultado |
|-----------|-----------|
| Backend build | ✅ exit 0 |
| Backend tests — total | ✅ 68 suítes / 1178 testes / 0 falhas |
| `schedule-tenant-deletion.spec.ts` — 23 testes | ✅ 23/23 |
| `tenant-deletion-hardened.spec.ts` — 43 testes | ✅ 43/43 |
| Frontend tsc `src/` | ✅ zero erros |
| Frontend build | ✅ exit 0 |

### Cobertura dos 23 novos testes

- Bloqueia `DEMO_INTERNAL`, `ATIVO`, `TRIAL`, tenant não encontrado
- Permite `INATIVO`, `SUSPENSO`
- Valida `reason` undefined, vazio, < 10 chars, exatamente 10 chars
- Respeita limite mínimo 1 dia, máximo 90 dias, padrão 15 dias
- Grava `scheduledDeletionAt` no tenant
- Grava `deletionNoticeSentAt` no tenant
- Chama `auditService.log` com `action: TENANT_UPDATED`
- Chama `timeline.recordEvent` com `severity: critical`
- NÃO deleta dados (apenas `save`, sem `delete`)
- `scheduledDeletionAt` é ~15 dias no futuro
- Retorna `success: true`, `scheduledDeletionAt`, `message`
- Hard delete ainda exige `SUPER_ADMIN_HARD_DELETE_ENABLED=true`
- Hard delete ainda exige `scheduledDeletionAt` não nulo
- Hard delete ainda exige `scheduledDeletionAt` vencido

---

## 8. Proteções mantidas intactas

| Proteção | Status |
|----------|--------|
| `SUPER_ADMIN_HARD_DELETE_ENABLED=false` em produção | ✅ Mantido |
| `NEXT_PUBLIC_HARD_DELETE_ENABLED=false` em produção | ✅ Mantido |
| Bloqueio DEMO_INTERNAL | ✅ Mantido |
| Bloqueio ATIVO e TRIAL | ✅ Mantido |
| Exigência de `scheduledDeletionAt` | ✅ Mantido |
| Exigência de data vencida | ✅ Mantido |
| `confirmText = 'EXCLUIR DEFINITIVAMENTE'` | ✅ Mantido |
| `confirmationToken = slug exato` | ✅ Mantido |
| `reason` ≥ 10 chars | ✅ Mantido |
| Audit log transacional pré-deleção | ✅ Mantido |
| Timeline registrada | ✅ Mantido |

---

## 9. Riscos residuais

| Risco | Severidade | Status |
|-------|------------|--------|
| `scheduledDeletionAt` setado + flags ativadas sem fluxo aprovado | Médio | Flags ainda são `false` em produção |
| Método legado `hardDeleteTenant` em `super-admin.service.ts` ainda existe | Baixo | Marcado `@deprecated`, não chamado pelo controller |
| `daysUntilDeletion=1` permite agendamento para amanhã | Baixo | Backend aceita, mas hard delete ainda exige data vencida |

---

## 10. Conclusão

O botão "Deletar Permanente" **não fica mais cinza sem explicação**. O Super Admin vê exatamente
qual bloqueio está ativo em cada situação. O fluxo completo para tenants `INATIVO`/`SUSPENSO`
agora existe:

```
INATIVO/SUSPENSO → "Agendar Exclusão" → scheduledDeletionAt = now+15d
  → [aguardar prazo] → scheduledDeletionAt vencido
  → [flags ativadas em ambiente controlado] → "Deletar Permanentemente" habilitado
  → confirmação forte (slug + 'EXCLUIR DEFINITIVAMENTE' + motivo) → hard delete
```

Nenhuma trava de segurança foi removida ou enfraquecida.
