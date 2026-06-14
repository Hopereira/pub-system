# IDE Master Prompt — Pub System

> Este arquivo é o contexto mestre para assistentes de IA (Cascade, Copilot, Cursor, etc.)
> que trabalham neste repositório. Leia antes de fazer qualquer alteração.

---

## O que é este projeto

**Pub System** — plataforma SaaS multi-tenant para bares, pubs e restaurantes.
- Backend: NestJS 11, TypeORM, PostgreSQL 17, Redis, BullMQ, Socket.IO
- Frontend: Next.js 16.2.6 (App Router; Turbopack no build), React 19.1.0, Tailwind CSS 4, shadcn/ui
- Infra: Docker, Nginx, Vercel, Oracle VM, Cloudflare, GitHub Actions CI/CD
- 1148 testes passando, 67 suites, em produção
- 40 migrations oficiais em `backend/src/database/migrations/`; não renomear a exceção histórica `1751200000000`
- Fases 13–14 concluídas: upload produto até 5MB, erro 413 reportado ao Super Admin, timezone `America/Sao_Paulo` aplicado em telas Super Admin, WebSocket público de comanda via token HMAC (`PUBLIC_COMANDA_TOKEN_SECRET`)

---

## Regras Absolutas (NUNCA violar)

```
1. NUNCA fazer synchronize: true no TypeORM
2. NUNCA alterar ou remover migrations já existentes
3. NUNCA remover o TenantGuard de rotas que precisam de isolamento
4. NUNCA expor senhas, JWT secrets ou chaves no código
5. NUNCA fazer schema changes sem migration correspondente
6. NUNCA quebrar os endpoints existentes sem versionar a API
7. NUNCA deletar arquivos sem verificar todos os imports/referências
```

---

## Arquivos Críticos — Não Mover, Não Renomear

| Arquivo | Motivo |
|---------|--------|
| `backend/src/database/data-source.ts` | TypeORM CLI e scripts de migration dependem do path |
| `backend/src/database/migrations/` | Migrations oficiais — nunca mover ou renomear |
| `backend/src/common/tenant/tenant-rls.middleware.ts` | RLS progressivo — central para isolamento |
| `backend/src/common/tenant/guards/tenant.guard.ts` | Isolamento de dados por tenant |
| `backend/src/auth/auth.service.ts` | Core de autenticação JWT |
| `backend/src/main.ts` | Entrypoint do NestJS |
| `frontend/src/middleware.ts` | Auth middleware do Next.js App Router |
| `.github/workflows/ci.yml` | CI/CD pipeline de produção |
| `docker-compose.micro.yml` | Docker de produção |
| `nginx/` | Configuração Nginx de produção |

---

## Padrões de Código

### Backend (NestJS)

**Criar novo módulo de domínio:**
```typescript
// 1. Entidade → estende TenantAwareEntity
@Entity('nome_tabela')
export class MinhaEntidade extends TenantAwareEntity { ... }

// 2. Repositório → estende BaseTenantRepository
@Injectable()
export class MinhaEntidadeRepository extends BaseTenantRepository<MinhaEntidade> { }

// 3. Migration → sempre nova migration para mudanças de schema
// NUNCA usar synchronize

// 4. Module → registrar no TypeOrmModule.forFeature([...])
// 5. Importar no AppModule ou módulo pai
```

**Rotas públicas (sem tenant):**
```typescript
@Public()           // Pula JwtAuthGuard
@SkipTenantGuard()  // Pula TenantGuard
```

**Super Admin (acesso cross-tenant):**
```typescript
@SkipTenantGuard()  // Pula TenantGuard
// Verificar cargo SUPER_ADMIN manualmente no handler
if (user.cargo !== 'SUPER_ADMIN') throw new ForbiddenException();
```

### Frontend (Next.js)

**Novo serviço:**
```typescript
// src/services/meuModuloService.ts
// Usar api.ts (Axios) — interceptors de JWT/refresh já configurados
import api from './api';
```

**Nova rota protegida:**
```typescript
// Criar em src/app/(protected)/
// O layout.tsx pai já aplica verificação de auth
```

**Nova rota pública:**
```typescript
// Criar fora de (protected)/
// Adicionar ao middleware.ts se precisar de lógica específica
```

---

## Módulos de Domínio Existentes

Backend (`backend/src/modulos/`):
`ambiente`, `analytics`, `audit`, `avaliacao`, `caixa`, `cliente`, `comanda`,
`empresa`, `evento`, `funcionario`, `legal`, `medalha`, `mesa`, `pagina-evento`,
`payment`, `pedido`, `plan`, `ponto-entrega`, `produto`, `turno`

Frontend (`frontend/src/services/`):
`ambienteService`, `analyticsService`, `authService`, `avaliacaoService`,
`caixaService`, `clienteService`, `comandaService`, `empresaService`,
`eventoService`, `funcionarioService`, `mesaService`, `paginaEventoService`,
`paymentService`, `pedidoService`, `planService`, `pontoEntregaService`,
`produtoService`, `rankingService`, `superAdminService`, `turnoService`

**Antes de criar algo novo, verifique se já existe.**

---

## Migrações — Fluxo Correto

```bash
# 1. Fazer mudanças nas entidades
# 2. Gerar migration
cd backend
npm run typeorm:migration:generate -- src/database/migrations/NomeDaMigration

# 3. Revisar o arquivo gerado em src/database/migrations/
# 4. Rodar localmente
npm run typeorm:migration:run

# 5. Commitar junto com a mudança na entidade
```

---

## Variáveis de Ambiente Relevantes

| Variável | Impacto |
|----------|---------|
| `DB_SSL=true` | Ativa SSL para banco cloud |
| `EMAIL_ENABLED=true/false` | Liga/desliga e-mails sem erro |
| `RLS_ENABLED=true` | Ativa Row Level Security |
| `RLS_DRY_RUN=true` | Audita RLS sem bloquear |
| `TENANT_SECURITY_MODE` | `legacy`/`hybrid`/`strict` |
| `SOCKET_IO_REDIS_ENABLED=true` | WebSocket multi-node via Redis |
| `BACKUP_DIR` | Diretório de backups automáticos |
| `SENTRY_DSN` | Rastreamento de erros (opcional) |

---

## Testes

```bash
# Backend completo
cd backend && npm test

# Específicos
npx jest --testPathPattern="super-admin|rls-modes|tenant"

# TypeCheck (sem compilar)
cd backend && npx tsc --noEmit
cd frontend && npx tsc --noEmit
```

---

## O que NÃO existe (não inventar)

- Não há módulo de `produtos` separado no frontend por categoria — é tudo em `produtoService`
- Não há autenticação por API key — apenas JWT
- Não há multi-database por tenant — isolamento é por `tenant_id`
- Não há GraphQL — apenas REST + WebSocket
- Não há Redis Cluster — apenas instância única (SOCKET_IO_REDIS_ENABLED é para adapter)

---

## Checklist antes de commitar

- [ ] `cd backend && npx tsc --noEmit` — sem erros
- [ ] `cd frontend && npx tsc --noEmit` — sem erros
- [ ] `cd backend && npm test -- --passWithNoTests` — todos passando
- [ ] Nenhuma migration existente alterada
- [ ] Nenhum secret no código
- [ ] Nenhum `console.log` esquecido em produção
- [ ] Imports sem referências circulares
