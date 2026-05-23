# Status Page Pública — Pub System

> Documentação técnica da Fase 8/12

---

## Visão geral

Página pública em `/status` que exibe a disponibilidade dos serviços do Pub System para clientes e visitantes, sem exigir autenticação e sem expor dados internos.

---

## Endpoint público

```
GET /public/status
```

**Proteção:** Nenhuma — sem autenticação, sem rate-limit crítico.

**Resposta:**

```json
{
  "overallStatus": "operational",
  "message": "Todos os sistemas estão operando normalmente.",
  "lastUpdatedAt": "2026-05-22T22:00:00.000Z",
  "components": [
    { "key": "web",      "name": "Aplicação Web",      "status": "operational" },
    { "key": "api",      "name": "API",                 "status": "operational" },
    { "key": "database", "name": "Banco de Dados",      "status": "operational" },
    { "key": "auth",     "name": "Login e Autenticação","status": "operational" },
    { "key": "orders",   "name": "Pedidos e Comandas",  "status": "operational" },
    { "key": "support",  "name": "Suporte",             "status": "operational" },
    { "key": "backup",   "name": "Backups",             "status": "operational" }
  ],
  "activeIncidents": [],
  "recentIncidents": []
}
```

**Status possíveis:**
| Status | Significado |
|--------|-------------|
| `operational` | Todos os serviços normais |
| `degraded` | Instabilidade leve (medium) |
| `partial_outage` | Interrupção parcial (high) |
| `major_outage` | Incidente crítico ativo (critical) |

---

## Campos adicionados à entidade `incidents`

| Campo | Tipo | Default | Descrição |
|-------|------|---------|-----------|
| `is_public` | boolean | `false` | Controla visibilidade pública |
| `public_title` | varchar(255) | null | Título amigável para clientes |
| `public_message` | text | null | Mensagem amigável para clientes |
| `public_status` | varchar(30) | null | `investigating` / `identified` / `monitoring` / `resolved` |
| `public_started_at` | timestamptz | null | Quando começou (visão pública) |
| `public_resolved_at` | timestamptz | null | Quando foi resolvido (visão pública) |
| `published_at` | timestamptz | null | Quando foi publicado pelo Super Admin |
| `published_by_email` | varchar(255) | null | Email do Super Admin que publicou |

---

## Endpoint Super Admin — publicar/despublicar

```
PATCH /super-admin/incidents/:id/publish
Authorization: Bearer <super-admin-token>
```

**Body:**
```json
{
  "isPublic": true,
  "publicTitle": "Instabilidade na API",
  "publicMessage": "Identificamos uma instabilidade e estamos trabalhando na correção.",
  "publicStatus": "investigating"
}
```

**Regras:**
- `isPublic: true` exige `publicTitle` e `publicMessage` preenchidos.
- `isPublic: false` despublica e registra `publicResolvedAt`.
- Só SUPER_ADMIN pode chamar.
- Gera evento no histórico do incidente.
- Gera audit log (`INCIDENT_PUBLISHED`, `INCIDENT_UNPUBLISHED`, `INCIDENT_PUBLIC_UPDATED`).

---

## Cálculo do status geral

```
critical → major_outage
high     → partial_outage
medium   → degraded
low/info → degraded
nenhum   → operational
```

---

## Segurança — dados que nunca aparecem no endpoint público

- `affectedTenants` / `tenantId`
- `createdByEmail` / `assignedToEmail` / `publishedByEmail`
- `metadata` / conteúdo interno
- `sourceId` / `requestId`
- `description` interna
- Stack traces, paths, IPs, secrets

---

## Frontend

**Página:** `frontend/src/app/status/page.tsx` (Server Component com metadata SEO)
**Client Component:** `frontend/src/app/status/StatusPageClient.tsx`
**Service:** `frontend/src/services/publicStatusService.ts`

Funcionalidades:
- Auto-refresh a cada 60 segundos
- Fallback de erro amigável ("Não foi possível carregar o status agora")
- Status geral com ícone e cor
- 7 componentes com dot indicator (pulsante quando operacional)
- Incidentes ativos em andamento
- Histórico dos últimos 30 dias
- Links para Suporte e Central de Ajuda
- Sem autenticação requerida

---

## Painel Super Admin

No modal de detalhe do incidente (`/super-admin/incidentes`) foi adicionada seção:

**"Publicar na Status Page"** com:
- Formulário para título público, mensagem pública e status público
- Aviso visível: *"Este texto será visível para clientes. Não inclua dados internos."*
- Botão "Publicar na status page" / "Atualizar mensagem pública" / "Despublicar"
- Estado publicado exibe badge verde com título/status atual

---

## Migration

| Migration | Objetivo | Reversível |
|-----------|----------|------------|
| `1748950000000-AddPublicFieldsToIncidents` | Adicionar 8 campos públicos + 2 índices na tabela `incidents` | ✅ |

---

## Audit Actions adicionados

| Action | Quando |
|--------|--------|
| `INCIDENT_PUBLISHED` | Primeira publicação |
| `INCIDENT_UNPUBLISHED` | Despublicação |
| `INCIDENT_PUBLIC_UPDATED` | Atualização de mensagem já publicada |
