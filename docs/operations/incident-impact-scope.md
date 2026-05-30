# Incident Impact Scope — ZD4.5

## O que é ImpactScope?

Campo automático adicionado a todo incidente que classifica o escopo de impacto da falha.
Permite filtros rápidos e triagem objetiva no painel Super Admin.

## Valores disponíveis

| Valor | Label | Quando é atribuído |
|---|---|---|
| `GLOBAL` | Global | Source contém `/health` (exceto `/health/ready`) ou `/auth/login` |
| `MULTI_TENANT` | Multi-Tenant | Múltiplos tenants afetados (manual) |
| `SINGLE_TENANT` | Tenant único | Service = `tenant` |
| `SINGLE_FEATURE` | Funcionalidade | Atribuição manual |
| `SINGLE_ROUTE` | Rota isolada | Source contém `/pedidos`, `/comandas`, `orders` |
| `INFRASTRUCTURE` | Infraestrutura | Source contém `/health/ready`, `redis`, `disk`, `bullmq`, `infra` |
| `FRONTEND_ONLY` | Frontend | Service = `frontend` ou conversão de erro de cliente |
| `BACKEND_ONLY` | Backend | Service = `api` ou `database` |
| `DEPLOY_RELATED` | Deploy | Source contém `rollback`, `deploy_fail`, `smoke_fail`, `kill_switch` |
| `BACKUP_ONLY` | Backup | Service = `backup` |
| `PAYMENT_ONLY` | Pagamentos | Service = `payment` |
| `WEBSOCKET_ONLY` | WebSocket | Service = `websocket` |
| `UNKNOWN` | Desconhecido | Nenhuma regra correspondeu |

## Onde é resolvido

`IncidentsService.resolveImpactScope({ source, service, severity })` — método síncrono, chamado em:

- `autoCreateOrUpdate` — ao criar incidente automático de qualquer fonte
- `createFromClientError` — ao converter erro de cliente em incidente

## Filtro na listagem

`GET /super-admin/incidents?impactScope=DEPLOY_RELATED`

Aceita qualquer valor do enum. Case-sensitive.

## Filtro de ACK

`GET /super-admin/incidents?acknowledged=true` — apenas reconhecidos  
`GET /super-admin/incidents?acknowledged=false` — apenas sem reconhecimento

## Endpoint de reconhecimento (ACK)

```
POST /super-admin/incidents/:id/acknowledge
Authorization: Bearer <super_admin_token>
```

Resposta:
```json
{
  "incident": { ... },
  "alreadyAcknowledged": false,
  "message": "Incidente reconhecido com sucesso."
}
```

Idempotente — chamar duas vezes retorna `alreadyAcknowledged: true` com o estado atual.

## Endpoint de conversão de erro em incidente

```
POST /super-admin/incidents/from-client-error/:clientErrorId
Authorization: Bearer <super_admin_token>
```

Resposta:
```json
{
  "incident": { ... },
  "created": true,
  "message": "Incidente criado com sucesso a partir do erro."
}
```

- Se já existe incidente aberto vinculado ao erro (por `sourceId` ou janela de 30 min): retorna `created: false` com o incidente existente.
- Popula automaticamente: `impactScope`, `affectedRoutes`, `runbookSlug`, `recommendedAction`, `metadata`.

## Novos campos na entidade `Incident`

| Campo | Tipo | Descrição |
|---|---|---|
| `impactScope` | `varchar(50)` | Escopo de impacto classificado |
| `affectedRoutes` | `jsonb` | Lista de rotas afetadas |
| `affectedServices` | `jsonb` | Lista de serviços afetados |
| `firstSeenRelease` | `varchar(128)` | Release onde o problema foi visto pela 1ª vez |
| `activeColor` | `varchar(32)` | Cor do deploy ativo no momento |
| `activeCommit` | `varchar(64)` | Commit ativo no momento |
| `acknowledgedAt` | `timestamptz` | Timestamp do reconhecimento |
| `acknowledgedBy` | `varchar(255)` | Email/ID de quem reconheceu |

Todos `NULL` por padrão. Migration: `1751100000000-AddImpactFieldsToIncidents`.

## Audit Log

| Ação | Quando |
|---|---|
| `INCIDENT_ACKNOWLEDGED` | Ao reconhecer um incidente pela 1ª vez |
| `CLIENT_ERROR_CONVERTED_TO_INCIDENT` | Ao converter erro de cliente em incidente |
