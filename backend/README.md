# Pub System — Backend

Backend do Pub System, SaaS multi-tenant para bares e restaurantes.

## Stack

- NestJS 11
- TypeORM 0.3
- PostgreSQL 17
- Redis
- BullMQ
- Socket.IO
- Jest

## Comandos principais

| Comando | Descrição |
|---------|-----------|
| `npm run start:dev` | Servidor de desenvolvimento |
| `npm run build` | Build de produção |
| `npm test` | Rodar testes |
| `npx tsc --noEmit` | Verificação TypeScript |
| `npm run migration:run` | Aplicar migrations em desenvolvimento |
| `npm run migration:run:prod` | Aplicar migrations em produção |
| `npm run seed:e2e` | Seed seguro para testes E2E |

## Porta padrão

`3000`

## Estrutura principal

| Pasta | Descrição |
|-------|-----------|
| `src/auth/` | Autenticação, JWT, refresh token e sessão |
| `src/common/` | Multi-tenant, guards, filtros, rate limit e utilitários |
| `src/database/` | TypeORM e migrations oficiais |
| `src/health/` | Health checks e métricas |
| `src/modulos/` | Módulos de domínio |

## Documentação

- [Índice de documentação](../docs/README.md)
- [Arquitetura](../docs/current/ARQUITETURA.md)
- [Variáveis de ambiente](../docs/current/ENV_VARS.md)
- [Migrations](../docs/database/migration-registry.md)
- [Segurança](../docs/current/SEGURANCA.md)

