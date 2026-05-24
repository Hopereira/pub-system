# Pub System — Frontend

Frontend do Pub System, SaaS multi-tenant para bares e restaurantes.

## Stack

- Next.js 16.2.6 (App Router)
- React 19.1.0
- TypeScript
- Tailwind CSS 4
- shadcn/ui
- Socket.IO Client
- Axios

## Comandos principais

| Comando | Descrição |
|---------|-----------|
| `npm run dev` | Servidor de desenvolvimento (Turbopack) |
| `npm run build` | Build de produção |
| `npm run start` | Servidor de produção |
| `npm test` | Rodar testes unitários |
| `npm run e2e` | Rodar testes Playwright E2E |

## Porta padrão

`3001`

## Estrutura principal

| Pasta | Descrição |
|-------|-----------|
| `src/app/` | Rotas (App Router) |
| `src/components/` | Componentes reutilizáveis |
| `src/services/` | Serviços de API (axios) |
| `src/contexts/` | Contextos React (Auth, Tenant) |
| `src/lib/` | Utilitários (logger, date-br, tenantLifecycle) |
| `src/hooks/` | Hooks customizados (WebSocket, etc.) |

## Documentação

- [Índice de documentação](../docs/README.md)
- [Stack frontend](../docs/architecture/frontend-stack.md)
- [API de backend](../docs/current/API.md)
- [Variáveis de ambiente](../docs/current/ENV_VARS.md)
- [Segurança e sessão](../docs/current/SEGURANCA.md)
