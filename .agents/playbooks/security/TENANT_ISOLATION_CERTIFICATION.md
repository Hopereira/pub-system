# Certificacao — Tenant Isolation

## Objetivo

Provar que Tenant A nao acessa dados do Tenant B por backend, frontend, WebSocket, jobs, cache, exports ou rotas publicas.

## Escopo

```text
@Public
@SkipTenantGuard
BaseTenantRepository
rawRepository
QueryBuilder
SQL raw
WebSocket
Scheduler
Jobs
BullMQ
Cache
Uploads
Exports
Analytics
Super Admin bypass
```

## Pre-requisitos

- Dois tenants de teste.
- Usuarios de roles diferentes.
- Ambiente seguro.
- Sem uso de dados reais sensiveis sem autorizacao.

## Fontes obrigatorias

- `.agents/core/CHECKLIST_BACKEND.md`
- `.agents/core/PROTOCOLO_FERRAMENTAS.md`
- `docs/current/SEGURANCA.md`
- `docs/architecture/multi-tenant.md`

## Ferramentas recomendadas

- Codebase Memory para contexto historico.
- Graphify para inventario de rotas e relacoes.
- Serena para simbolos/referencias.
- Playwright e integration tests para prova.

## Comandos permitidos

- Testes automatizados em ambiente local/teste.
- Inventario de decorators e queries.

## Comandos proibidos

- Explorar dados reais de outros tenants.
- Alterar producao para fazer teste passar.
- Desabilitar guards/checkers.

## Evidencias necessarias

- Inventario de rotas publicas/skip.
- Prova por endpoint ou classe de endpoint.
- Prova de WebSocket/cache/jobs quando aplicavel.
- Resultado esperado por tenant.

## Criterios PASS

- Nenhuma rota/jornada permite cross-tenant.
- Bypasses globais justificados e restritos.

## Criterios FAIL

- Qualquer leitura ou mutacao cross-tenant indevida.

## Criterios NAO COMPROVADO

- Rotas sem teste ou sem evidencia suficiente.

## Riscos

P0 de vazamento ou corrupcao cross-tenant.

## Rollback quando aplicavel

Nao aplicavel a auditoria; correcoes devem ocorrer em tarefa separada.

## Relatorio esperado

Matriz por rota/fluxo com status e evidencias.
