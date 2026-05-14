# Painel de Incidentes e Alertas 24/7

## Visão Geral

O Painel de Incidentes é um módulo operacional exclusivo para **Super Admins** que centraliza o gerenciamento de incidentes de plataforma em tempo real, agrega a saúde dos serviços, e integra-se automaticamente com módulos de erros de clientes e tickets de suporte.

---

## Módulo Backend: `src/modulos/incidents/`

### Entidades

| Entidade | Tabela | Descrição |
|---|---|---|
| `Incident` | `incidents` | Incidente principal com status, severidade, serviço e timestamps de ciclo de vida |
| `IncidentEvent` | `incident_events` | Linha do tempo de eventos por incidente (CASCADE DELETE) |
| `IncidentAffectedTenant` | `incident_affected_tenants` | Tenants afetados por incidente (UNIQUE por incidente+tenant) |

### Tipos

**Status:** `open → investigating → identified → monitoring → resolved → closed / cancelled`

**Severidade:** `info | low | medium | high | critical`

**Serviço:** `api | database | frontend | websocket | email | backup | payment | storage | cloudflare | vercel | support | security | tenant | unknown`

### Rotas REST (Super Admin only)

| Método | Rota | Descrição |
|---|---|---|
| `GET` | `/super-admin/platform-health` | Saúde consolidada da plataforma |
| `GET` | `/super-admin/incidents` | Lista com filtros e paginação |
| `GET` | `/super-admin/incidents/:id` | Detalhe completo com events + affectedTenants |
| `POST` | `/super-admin/incidents` | Criar incidente manual |
| `PATCH` | `/super-admin/incidents/:id` | Atualizar title/description/severity/status/service/assignee |
| `POST` | `/super-admin/incidents/:id/events` | Adicionar evento ao histórico |
| `POST` | `/super-admin/incidents/:id/resolve` | Resolver incidente (com motivo) |
| `POST` | `/super-admin/incidents/:id/close` | Fechar incidente resolvido/cancelado |
| `POST` | `/super-admin/incidents/:id/affected-tenants` | Adicionar tenant afetado |
| `DELETE` | `/super-admin/incidents/:id/affected-tenants/:tenantId` | Remover tenant afetado |

### Filtros disponíveis (GET /super-admin/incidents)

- `status`, `severity`, `service` — filtros de enum
- `tenantId` — filtra por tenant afetado
- `dateFrom`, `dateTo` — faixa de detecção
- `search` — busca em title/description (ILIKE)
- `page`, `limit` (max 100)

### Platform Health Endpoint

`GET /super-admin/platform-health` agrega:
- Ping de banco de dados
- Status do backup (via `BackupCheckJob.runManualCheck()`)
- Contagem de incidentes abertos / críticos
- Contagem de `client_error_reports` críticos na última hora
- Contagem de `support_tickets` críticos em aberto

**Retorna `overallStatus`:** `ok | degraded | down | unknown`

---

## Integrações Automáticas

### ClientErrorsService → Incidentes

Após salvar um `ClientErrorReport`, a função `maybeCreateIncident` verifica:
- `severity === 'critical'` → cria/atualiza incidente no serviço `frontend`
- `apiStatusCode` em `[500, 502, 503, 504]` → cria/atualiza incidente no serviço `api`

### SupportService → Incidentes

Após criar um `SupportTicket` com `priority === 'critical'`, cria/atualiza incidente no serviço `support`.

### Deduplicação automática (`autoCreateOrUpdate`)

Antes de criar um novo incidente:
1. Verifica se existe incidente aberto com mesmo `source + sourceId`
2. Se não, verifica incidente aberto do mesmo `service + source` na janela de 30 minutos

Se encontrar, adiciona apenas um evento de atualização. Caso contrário, cria novo incidente.

---

## Timeline de Tenants

Quando um incidente é resolvido, todos os tenants afetados recebem um evento na timeline do tipo:
- `incident_created` / `incident_updated` / `incident_resolved`

---

## Auditoria

Todas as ações de incidentes são registradas no audit log com as seguintes `AuditAction`:
- `INCIDENT_CREATED`, `INCIDENT_UPDATED`, `INCIDENT_RESOLVED`, `INCIDENT_CLOSED`
- `INCIDENT_EVENT_ADDED`, `INCIDENT_AFFECTED_TENANT_ADDED`, `INCIDENT_AFFECTED_TENANT_REMOVED`

---

## Segurança

- **Somente SUPER_ADMIN** — verificação dupla (JwtAuthGuard + checkSuperAdmin manual)
- **@SkipTenantGuard()** — rotas não pertencem a nenhum tenant
- **sanitizeAuditData** aplicado em metadata de todos os objetos persisidos
- Sem armazenamento de tokens, senhas ou dados sensíveis em incidentes
- LGPD: nenhum dado pessoal identificável é armazenado no `metadata` de incidentes automáticos

---

## Migration

`1747800000000-CreateIncidentsTables.ts`

Cria: `incidents`, `incident_events`, `incident_affected_tenants`

Adiciona ao enum `audit_logs_action_enum`: 7 novos valores de incidentes.

---

## Frontend

### Serviço: `src/services/superAdminIncidentService.ts`

Exporta: `listIncidents`, `getIncident`, `createIncident`, `updateIncident`, `addIncidentEvent`, `resolveIncident`, `closeIncident`, `addAffectedTenant`, `removeAffectedTenant`, `getPlatformHealth`

Labels: `INCIDENT_STATUS_CONFIG`, `INCIDENT_SEVERITY_CONFIG`, `INCIDENT_SERVICE_LABELS`, `PLATFORM_HEALTH_STATUS_CONFIG`

### Página: `/super-admin/incidentes`

- **Painel de saúde** com status geral, métricas e estado por serviço
- **Filtros** por status, severidade, serviço, busca livre
- **Lista paginada** de incidentes com badges de status/severidade
- **Modal de detalhe** com histórico de eventos, tenants afetados, campo de atualização
- **Ações inline**: Investigando → Causa identificada → Resolver → Fechar
- **Criar incidente manual** com título, descrição, severidade e serviço

### Sidebar: link "Incidentes" com ícone `AlertTriangle`, visível apenas para SUPER_ADMIN

---

## Testes

**40 suites / 560 testes** — todos passando

Novos testes em `src/modulos/incidents/tests/incidents.spec.ts`:
- `findAll` — paginação, limite, filtros por status/severidade/serviço
- `findById` — sucesso e NotFoundException
- `create` — criação e sanitização de metadata
- `resolve` — timestamps e status corretos
- `close` — permite fechar resolved/cancelled, bloqueia open
- `addEvent` — adiciona evento ao incidente
- `addAffectedTenant` — adiciona e retorna existente sem duplicata
- `removeAffectedTenant` — remove e lança NotFoundException
- `getPlatformHealth` — ok, unknown backup, DB down
- `autoCreateOrUpdate` — cria novo, atualiza existente, não lança em falha
