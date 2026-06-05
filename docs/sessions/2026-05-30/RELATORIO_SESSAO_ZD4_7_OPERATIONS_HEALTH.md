# Relatório de Sessão — ZD4.7 — Operations Health Panel

**Data:** 2026-05-30
**Commits:** d158a33e, 37093b23, a178c8d5, 7fd48dcb
**Branch:** main

---

## Objetivo / Situação Inicial

O painel de operações (ZD4.1) estava implementado, mas o `OperationsService` não conseguia ler o diretório de deploy dentro do container Docker porque o volume `/deploy` não estava montado. Além disso, o TTL do cache para checks Redis/BullMQ estava configurado com `5ms` em vez de `5000ms`, fazendo o cache expirar imediatamente.

---

## Diagnóstico

### Bug 1 — Volume `/deploy` não montado
- **Sintoma:** `OperationsService` lançava erro ao tentar ler `deploy.json` em `/deploy/`.
- **Causa:** `docker run` no CI não montava `-v ~/pub-system/deploy:/deploy:ro`.
- **Localização:** `.github/workflows/ci.yml` — steps `docker run` do container candidato e do container final.

### Bug 2 — Cache TTL 5ms
- **Sintoma:** Health check de Redis/BullMQ nunca cacheava — sempre fazia nova query.
- **Causa:** `ttl: 5` interpretado como 5ms em vez de 5s (API do `keyv` usa milissegundos).
- **Localização:** `backend/src/modulos/operations/operations.service.ts`

### Bug 3 — `operations.service.ts` na tenant-unsafe allowlist
- **Sintoma:** CI falhou em `tenant:unsafe-check` — `SELECT 1` de health check usa `createQueryBuilder` raw.
- **Causa:** Entry não estava na allowlist.
- **Localização:** `backend/scripts/tenant-unsafe-allowlist.json`

---

## Documentação Consultada

- `.github/workflows/ci.yml` — configuração dos containers Docker no deploy
- `backend/src/modulos/operations/operations.service.ts` — código de health check
- `backend/scripts/tenant-unsafe-allowlist.json` — allowlist existente

---

## Arquivos Modificados

| Arquivo | Tipo | Justificativa |
|---------|------|---------------|
| `.github/workflows/ci.yml` | fix | Adicionar `-v ~/pub-system/deploy:/deploy:ro` em ambos os `docker run` (candidato e produção) |
| `backend/src/modulos/operations/operations.service.ts` | fix | TTL `5` → `5000` (milissegundos) |
| `backend/scripts/tenant-unsafe-allowlist.json` | fix | Entrada `operations.service.ts` com reason `SUPER_ADMIN_GLOBAL` e justificativa `SELECT 1 health check` |

---

## Testes Realizados

| Teste | Resultado |
|-------|-----------|
| CI pipeline após fix do volume | ✅ deploy candidato sobe sem erro de `/deploy` |
| Cache TTL 5000ms | ✅ health check cacheado por 5s |
| `tenant:unsafe-check` | ✅ passa com nova allowlist entry |

---

## Commits desta Sub-sessão

| Hash | Mensagem |
|------|----------|
| `37093b23` | fix(deploy): mount deploy dir into backend containers for OperationsService |
| `a178c8d5` | fix(operations): correct cache TTL from 5 to 5000ms for Redis/BullMQ health check |
| `7fd48dcb` | fix: add operations.service.ts to tenant-unsafe allowlist (SELECT 1 health check) |

---

## Estado Final

- `OperationsService` lê `/deploy/deploy.json` corretamente dentro do container.
- Cache de health check funciona com TTL de 5 segundos.
- CI passa sem warnings de tenant-unsafe.

---

## Risco Residual / Próximas Ações

- ZD4.8 — Restore test de backup em produção.
