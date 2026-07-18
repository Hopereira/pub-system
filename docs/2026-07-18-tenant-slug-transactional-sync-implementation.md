# Implementação — Sincronização transacional de slug

## Causa raiz

`PATCH /empresa/slug` persistia somente `Empresa.slug`, enquanto `Tenant.slug` continuava sendo lido por outros fluxos. A escrita parcial permitia divergência entre os dois identificadores e não invalidava o cache em memória do resolvedor.

## Comportamento anterior

- O tenant era inferido pelo `BaseTenantRepository` apenas na busca da empresa.
- Somente `Empresa.slug` era salvo.
- Não havia transação, lock, atualização de `Tenant.slug`, auditoria explícita ou invalidação do `TenantResolverService`.
- Conflitos dependiam apenas da constraint de `Empresa.slug`.

## Correção aplicada

O endpoint e o contrato de resposta foram preservados. O serviço agora:

1. obtém `tenantId` do `TenantContextService`;
2. reutiliza `normalizeSlug` do DTO;
3. rejeita slug reservado;
4. abre uma única transação TypeORM;
5. bloqueia o `Tenant` e a `Empresa` do tenant autenticado com lock pessimista;
6. valida conflitos em `Tenant.slug` e `Empresa.slug`;
7. salva as duas entidades pelo mesmo `EntityManager`;
8. invalida caches após commit;
9. registra auditoria sanitizada após commit.

## Transação

Foi reutilizado `DataSource.transaction(async manager => ...)`, padrão já existente no projeto. Os dois saves usam o mesmo `EntityManager`. Qualquer exceção no carregamento, validação ou persistência rejeita o callback e o TypeORM executa rollback integral.

Não foi criado transaction helper.

## Fonte de tenantId

A única fonte usada pelo fluxo é `TenantContextService.getTenantId()`, preenchido no pipeline autenticado e request-scoped. A empresa é carregada por `tenantId`; não existe fallback por slug, ID de empresa, busca global ou criação automática.

## Validação de unicidade

- `Tenant.slug` possui índice único `idx_tenants_slug` e coluna `unique`.
- `Empresa.slug` possui índice único `idx_empresas_slug` e coluna `unique`.
- Há pré-checagem nas duas entidades para respostas de domínio determinísticas.
- As constraints permanecem como defesa final para requests concorrentes.
- Violação PostgreSQL `23505` é convertida em `SLUG_ALREADY_IN_USE`.

Nenhuma consulta ao banco vivo foi executada e não há migration dedicada de slug no diretório atual. A confirmação local é baseada no metadata TypeORM das entidades; a existência física dos índices em produção não foi medida nesta sessão.

## Empresa ausente

O fluxo retorna `404` com código `EMPRESA_NOT_FOUND_FOR_TENANT`. `Tenant.slug` não é salvo, nenhuma empresa é criada e não há fallback para outra empresa.

Tenant ausente retorna `TENANT_NOT_FOUND`.

## Concorrência

- Alterações simultâneas do mesmo tenant são serializadas pelo lock pessimista no registro de `Tenant`, seguido pelo lock da `Empresa` correspondente.
- Requests de tenants diferentes disputando o mesmo slug são protegidos pelos índices únicos.
- Slug igual ao valor já sincronizado é idempotente e não gera save, cache invalidation ou auditoria.
- Retry após conflito inicia nova transação sem depender de estado parcial.

## Cache

Após commit, o serviço invalida:

- cache por ID do tenant;
- slug anterior de `Tenant`;
- slug anterior de `Empresa`, quando divergente;
- slug novo;
- demais chaves tenant-scoped rastreadas pelo `CacheInvalidationService`.

Não foi criada infraestrutura nova de cache. Falhas antes do commit não invalidam cache.

## Compatibilidade frontend

O frontend continua usando exclusivamente:

- método: `PATCH`;
- endpoint: `/empresa/slug`;
- payload: `{ slug }`;
- resposta: `{ slug, publicUrl }`.

A página existente continua atualizando o estado local e exibindo mensagens do backend. O novo erro de empresa ausente já é compatível com o tratamento genérico por `response.data.message`; nenhuma alteração na página ou no service foi necessária.

## Arquivos alterados

- `backend/src/modulos/empresa/dto/update-slug.dto.ts`
- `backend/src/modulos/empresa/empresa.controller.ts`
- `backend/src/modulos/empresa/empresa.module.ts`
- `backend/src/modulos/empresa/empresa.service.ts`
- `backend/src/modulos/empresa/empresa.service.spec.ts`
- `frontend/src/services/__tests__/tenantSettingsService.test.ts`
- `docs/2026-07-18-tenant-slug-transactional-sync-implementation.md`
- `docs/sessions/2026-07-18/RELATORIO_SESSAO_SLUG_TENANT_SUPER_ADMIN.md`

## Testes

A cobertura focada inclui:

- sincronização de `Tenant.slug` e `Empresa.slug`;
- mesmo `EntityManager` transacional;
- falhas nos saves de Tenant e Empresa;
- empresa e tenant ausentes;
- conflito em cada entidade e violação final de constraint;
- idempotência, reparo de divergência e retry;
- normalização, maiúsculas, espaços externos e caracteres inválidos;
- locks de concorrência;
- isolamento pelo `tenantId` do contexto;
- ausência de fallback global;
- auditoria sem e-mail, IP, user-agent, token ou PII;
- contrato frontend do endpoint existente.

## Validações

- Backend focado: 1 suíte, 23 testes passando.
- Frontend focado: 1 suíte, 1 teste passando.
- Backend TypeScript: `npx tsc --noEmit` aprovado.
- Frontend typecheck: aprovado.
- Backend lint global: aprovado com 0 erros e 167 warnings preexistentes; lint dos arquivos alterados sem findings.
- Frontend lint global: aprovado com 0 erros e 150 warnings preexistentes; lint do teste novo sem findings.
- Backend build: aprovado.
- Frontend build: aprovado; 78 páginas estáticas geradas.
- `git diff --check`: aprovado para arquivos rastreados; arquivos novos também foram revisados integralmente.
- Nenhum teste de banco vivo, migration ou correção de dados foi executado.

## Duplicações evitadas

- Um único `updateSlug` permanece como fluxo de alteração.
- `normalizeSlug` é definido uma vez no DTO e reutilizado pelo transform e pelo service.
- A checagem de unicidade fica no mesmo callback transacional, com constraints como defesa final.
- Foram reutilizados `DataSource.transaction`, `TenantContextService`, `TenantResolverService`, `CacheInvalidationService` e `AuditService`.

`Duplicate slug update implementation review: PASS`

## Pendências não bloqueantes

- A existência física dos índices únicos em produção ainda não foi verificada.
- O banco vivo ainda não foi consultado para medir tenants já divergentes.
- Esta correção impede novas divergências, mas não corrige registros antigos.
- O login ainda depende de `Empresa.slug`.
- O Super Admin ainda localiza e diagnostica a empresa por slug.

## Fora de escopo

- Correção automática de dados existentes.
- Migration ou execução de migration.
- Alteração do login ou do `TenantResolverService`.
- Alteração do Super Admin ou health check.
- Fallback global por slug.
- Merge ou deploy.

## Próximos micro-PRs

1. Corrigir lookup/health do Super Admin para localizar `Empresa` por `tenantId`.
2. Resolver login diretamente por `Tenant.slug`.
