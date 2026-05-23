# Revalidação Automática do Turno — Pub System

> Documentação técnica da Fase 9/12

---

## Visão geral

Quando o `EmployeeSessionGuard` encerra automaticamente o turno de um funcionário operacional após 8 horas de check-in, o frontend pode manter estado visual desatualizado (turno ainda aparecendo como "ativo") até que o usuário tente executar uma ação.

Esta feature implementa revalidação periódica e reativa, garantindo que o estado de turno do frontend seja atualizado sem ação manual do usuário.

---

## Diagnóstico inicial — Estado antes desta fase

| Questão | Resposta antes da Fase 9 |
|---------|--------------------------|
| Polling de turno existia? | ❌ Não |
| `visibilitychange` revalidava turno? | ❌ Não |
| `online` revalidava turno? | ❌ Não |
| Aviso de expiração iminente? | ❌ Não |
| Aviso de turno expirado no card? | Apenas ao tentar check-out manual |
| `turnoStatus` (minutesRemaining) disponível? | ❌ Não |
| SUPER_ADMIN/ADMIN/GERENTE protegidos? | ✅ Sim (TurnoContext já ignorava) |
| WebSocket de check-out? | ✅ Sim (para check-out explícito) |

**Divergência encontrada na documentação:**  
`docs/auth/employee-session-8h-policy.md` descreve comportamento **antigo e errado** (throw 401 SESSION_EXPIRED_OPERATIONAL → logout). O código real desde commit f6754b5 faz **checkout automático silencioso** e o funcionário continua logado. A documentação está desatualizada e precisa ser revisada separadamente.

---

## Endpoint adicionado

```
GET /turnos/me/status
Authorization: Bearer <token>
```

**Proteção:** `JwtAuthGuard` — autenticado, tenant-seguro (JWT contém `userId` e `cargo`).  
**Custo:** Query leve — `SELECT id, checkIn, funcionarioId FROM turnos_funcionario WHERE funcionarioId = ? AND ativo = true AND checkOut IS NULL` com índice composto existente.

**Resposta — turno ativo:**
```json
{
  "hasActiveTurno": true,
  "requiresCheckIn": false,
  "reason": null,
  "message": null,
  "turnoId": "...",
  "checkedInAt": "2026-05-22T10:00:00.000Z",
  "expiresAt": "2026-05-22T18:00:00.000Z",
  "minutesRemaining": 342
}
```

**Resposta — turno expirado:**
```json
{
  "hasActiveTurno": false,
  "requiresCheckIn": true,
  "reason": "TURNO_EXPIRED",
  "message": "Seu turno foi encerrado automaticamente por segurança. Faça check-in novamente para continuar.",
  "turnoId": "...",
  "checkedInAt": "2026-05-22T10:00:00.000Z",
  "expiresAt": "2026-05-22T18:00:00.000Z",
  "minutesRemaining": 0
}
```

**Resposta — sem turno ativo:**
```json
{
  "hasActiveTurno": false,
  "requiresCheckIn": true,
  "reason": "NO_ACTIVE_TURNO",
  "message": "Nenhum turno ativo. Faça check-in para começar a trabalhar.",
  "turnoId": null,
  "checkedInAt": null,
  "expiresAt": null,
  "minutesRemaining": null
}
```

**Resposta — ADMIN/GERENTE/SUPER_ADMIN (não operacionais):**
```json
{
  "hasActiveTurno": false,
  "requiresCheckIn": false,
  "reason": null,
  "message": null,
  "turnoId": null,
  "checkedInAt": null,
  "expiresAt": null,
  "minutesRemaining": null
}
```

---

## Cargos operacionais afetados

| Cargo | Afetado pelo polling? |
|-------|-----------------------|
| GARCOM | ✅ |
| CAIXA | ✅ |
| COZINHEIRO | ✅ |
| COZINHA (alias) | ✅ |
| BARTENDER | ✅ |
| ADMIN | ❌ — não faz polling |
| GERENTE | ❌ — não faz polling |
| SUPER_ADMIN | ❌ — não faz polling |

---

## Estratégia de revalidação no frontend

### Polling periódico
- Intervalo: **15 minutos**
- Inicia ao montar `TurnoProvider` (somente para roles operacionais)
- Interval limpo no unmount — sem vazamento de memória

### Eventos reativos
- **`visibilitychange`**: revalida ao voltar foco da aba (usuário voltou após longa ausência)
- **`online`**: revalida ao reconectar à internet
- **WebSocket `funcionario_check_in`**: revalida imediatamente após novo check-in

### Guard de chamadas simultâneas
- `revalidating` ref — evita requests paralelas se vários eventos dispararem juntos

---

## Notificações ao usuário

| Situação | Mensagem | Duração |
|----------|----------|---------|
| Turno expirado detectado | "Seu turno foi encerrado automaticamente por segurança. Faça check-in novamente para continuar." | 10s |
| ≤ 30 min restantes | "Seu turno expira em aproximadamente X minuto(s). Conclua suas atividades e faça check-out." | 8s |

- Toast `id` fixo (`turno-expired`, `turno-warning`) — evita duplicatas
- Aviso de expiração notificado **uma única vez** por turno (flag `expiredNotified`)
- Aviso de iminência notificado **uma única vez** por turno (flag `warningNotified`)
- Ao novo check-in: flags resetadas

---

## UI no `CardCheckIn`

Dois novos blocos condicionais:

1. **Turno expirado** (`!turnoAtivo && turnoStatus.reason === 'TURNO_EXPIRED'`):
   - Banner âmbar com ícone `AlertTriangle`
   - "Seu turno foi encerrado automaticamente por segurança. Faça check-in para continuar."

2. **Expiração iminente** (`turnoAtivo && minutesRemaining ≤ 30`):
   - Banner amarelo com ícone `Clock`
   - "Seu turno expira em aproximadamente X minuto(s). Conclua suas atividades."

---

## Garantias de segurança

| Garantia | Como |
|----------|------|
| Não remove `sessionStorage['access_token']` | ✅ revalidação nunca toca em token |
| Não chama refresh global | ✅ `getMeuStatus()` usa token da aba |
| Não cria loop de redirect | ✅ sem redirect — apenas toast + estado |
| Não afeta ADMIN/GERENTE/SUPER_ADMIN | ✅ `isOperational` filtra |
| Não faz polling em telas públicas | ✅ `TurnoProvider` só monta em área protegida |
| Não quebra multi-aba | ✅ cada aba tem token independente |
| Backend é fonte da verdade | ✅ frontend apenas consulta e reage |
| Tenant isolation | ✅ JWT contém `userId` do tenant correto |

---

## Arquivos criados/modificados

| Arquivo | Tipo |
|---------|------|
| `backend/src/modulos/turno/turno.service.ts` | Modificado — `getMeuStatus()` + `TurnoMeStatus` |
| `backend/src/modulos/turno/turno.controller.ts` | Modificado — `GET /turnos/me/status` |
| `backend/src/modulos/turno/tests/turno-me-status.spec.ts` | Criado — 12 testes |
| `frontend/src/types/turno.ts` | Modificado — `TurnoMeStatus` |
| `frontend/src/services/turnoService.ts` | Modificado — `getMeuStatus()` |
| `frontend/src/context/TurnoContext.tsx` | Modificado — polling, visibilitychange, online, toasts |
| `frontend/src/components/turno/CardCheckIn.tsx` | Modificado — banners de aviso |

---

## Melhorias futuras (fora do escopo)

- **WebSocket de turno expirado**: evento `turno.expired` emitido pelo backend ao fazer checkout automático — eliminaria polling completamente.
- **Cache Redis no endpoint**: para tenants com muitos funcionários operacionais simultâneos, cache de 30-60s reduziria carga de DB.
- **Revisão de `docs/auth/employee-session-8h-policy.md`**: documentação desatualizada (descreve comportamento antigo de logout).
