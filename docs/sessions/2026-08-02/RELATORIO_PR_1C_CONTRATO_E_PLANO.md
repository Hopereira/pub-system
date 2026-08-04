# RELATORIO PR 1C - CONTRATO TECNICO E PLANO

Data: 2026-08-02<br>
Base: `c52659c66ae2e8d53e36751a1cad377010bc8d47`<br>
Worktree: `D:\Ficando_rico\Projetos\pub-system-tenant-recovery-pr1c-audit`<br>
Branch: `audit/tenant-recovery-pr1c-discovery`

## 1. Contexto e decisoes aprovadas

O PR 1C e a fundacao de lifecycle de `tenant_recovery_packages`. O modulo sera interno, organizado para uso futuro, mas nao sera importado pelo `AppModule`. O PR inclui repository dedicado, service de lifecycle, state machine explicita, criacao idempotente, transicoes atomicas, lock transacional PostgreSQL por tenant, consultas explicitamente tenant-scoped, erros sanitizados e testes unitarios/PostgreSQL.

Ficam fora: captura, controller, endpoint, UI, fila, worker, processor, Redis, GCS, storage remoto, signed URL, scheduler, listener, restore, hard delete, cancelamento, retencao automatica, download, `Feature.BACKUP_EXPORT`, feature flag, registro runtime e qualquer alteracao de producao.

O principal continua contendo alteracoes locais preexistentes. Esta auditoria foi feita no worktree isolado baseado em `origin/main`; `STATUS_PROJETO.md`, `.agents/` e outros arquivos untracked do principal nao sao fonte de verdade dessa base.

## 2. Estado inicial

O worktree iniciou limpo, sem staged, sem untracked e com `HEAD` igual a `origin/main` e ao squash commit acima. A branch de auditoria permanece somente local e nenhum push foi realizado. Nao foram executados pull, merge, rebase, reset, stash, commit ou push.

## 3. Documentacao relida e divergencias

| Documento | Estado descrito | Confere com codigo | Divergencia relevante |
|---|---|---|---|
| `docs/tenant/tenant-recovery-package-contract.md` | Contrato PR 1A/1B, captura local deterministica, sem runtime | Sim | Nao define lifecycle operacional do PR 1C |
| `docs/architecture/multi-tenant.md` | `PaymentTransaction` tratado como global | Parcial | O registry real do recovery o classifica como `TENANT_DIRECT`; o registry e a fonte para o package |
| `docs/architecture/infrastructure.md` | Compose micro oficial, VM de 1 GB, Redis externo em producao | Sim, com ressalvas | A capacidade atual nao foi confirmada por SSH |
| `docs/current/ARQUITETURA.md` | Redis descrito em trechos como dev-only | Nao | Health publico e infraestrutura indicam Redis/BullMQ produtivos; o texto deve ser corrigido em documento futuro |
| `docs/current/STATUS_PROJETO.md` | Estado operacional recente | Nao auditado na base | Arquivo untracked no principal e ausente de `origin/main` |
| `docs/sessions/2026-07-31/RELATORIO_RECUPERACAO_INFRA_PRODUCAO_2026-07-31.md` | Relato historico de VM saudavel | Nao e prova atual | Nao usar para inferir estado presente |
| PR 1A/1B e testes do modulo | Contrato, registry e capture engine | Sim | Capture engine continua sem caller runtime |

O registry atual e a referencia correta para `PaymentTransaction`: a entidade e tenant-scoped no recovery apesar da descricao antiga em `multi-tenant.md`. Redis nao deve ser chamado apenas de dev-only: o health publico reportou Redis e BullMQ em modo Redis, embora o compose micro nao crie um servico Redis local.

## 4. Entity e migration audit

Entity: `backend/src/modulos/tenant-recovery/entities/tenant-recovery-package.entity.ts`. Migration: `backend/src/database/migrations/1752300000000-CreateTenantRecoveryPackages.ts`.

| Campo | Coluna/tipo | Nulo/default | Indice/constraint | Uso no PR 1C | Risco |
|---|---|---|---|---|---|
| id | `id` uuid | nao / gerado | PK | referencia interna | baixo |
| tenant de origem | `source_tenant_id` uuid | nao | ativo e indices | filtro obrigatorio e lock | baixo |
| relacao | `tenant_relation_id` uuid | sim | FK `SET NULL` | nao e usado para autorizacao | relacao pode desaparecer |
| snapshot | `tenant_snapshot` jsonb | sim | nenhum | nao necessario para transicao | conteudo futuro deve ser sanitizado |
| status | varchar(32) | nao / `PENDING` | unique parcial ativo | state machine | valores textuais devem usar enum |
| trigger | varchar(48) | nao | nenhum | operacao fixa `SUPER_ADMIN_MANUAL` | nao ha operation generica |
| versoes | format/schema/application/migration | parcial | nenhum | preservadas, sem exigir runtime | compatibilidade futura |
| componentes | database/storage/files/verification/restore status | nao / defaults | nenhum | nao alterar fora do lifecycle permitido | sem storage no PR 1C |
| artifact | manifest/prefix/checksum | sim | nenhum | metadata de conclusao futura | sem GCS nesta fase |
| contadores | row/object/size bigint | nao / zero | nenhum | validar como nao negativos | limite precisa benchmark |
| idempotencia | `idempotency_key_hash` char(64) | sim | indice por tenant | deduplicacao | nao guarda chave bruta |
| timestamps | started/completed/verified/restore/expires | sim | nenhum | `startedAt`, `completedAt` | nao ha `failedAt` |
| actor | `created_by_id` uuid | sim | nenhum, sem FK | ator interno | nao ha actor type |
| erro | code/message varchar | sim | nenhum | erro sanitizado | `completedAt` sera timestamp de falha |
| auditoria | created/updated timestamps | nao / automatico | nenhum | ordenacao e concorrencia | nao substitui audit log |

A migration cria `ux_trp_one_active_per_tenant (source_tenant_id) WHERE status IN ('PENDING','RUNNING','VERIFYING')`, alem dos indices de created-at e idempotencia. A constraint coincide exatamente com os estados ativos do contrato.

### 4.1 Sufficiency decision

Para o escopo aprovado, o schema e suficiente sem migration: suporta `PENDING`, `RUNNING`, `COMPLETED`, `FAILED`, hash por tenant, um ativo por tenant, timestamps de inicio/conclusao e erro sanitizado. O PR fixa a operacao em `SUPER_ADMIN_MANUAL`, usa `createdById` quando fornecido e nao expoe caller runtime.

O schema nao suporta genericamente `operation`, `requestedByActorType`, `correlationId`, `failedAt` nem digest de payload. Isso e uma limitacao documentada, nao uma migration implicita: payload aprovado e somente a tupla fixa `version + operation fixa + sourceTenantId + chave normalizada`; correlacao e actor type ficam para a camada futura de requisicao/auditoria. Se o produto exigir esses dados persistidos, deve ser aberta uma decisao separada: **MIGRATION NECESSARIA - DECISAO HUMANA**.

## 5. State machine

Somente os estados existentes no enum serao usados pelo PR 1C.

| Origem | Destino | Permitida | Metodo | Condicao |
|---|---|---|---|---|
| `PENDING` | `RUNNING` | sim | `claimPackage` | package e tenant coincidem; claim condicional |
| `RUNNING` | `COMPLETED` | sim | `markCompleted` | metadata valida; checksum hexadecimal de 64 caracteres |
| `RUNNING` | `FAILED` | sim | `markFailed` | erro sanitizado; sem stack |
| `COMPLETED` | qualquer | nao | nenhum | terminal no PR 1C |
| `FAILED` | qualquer | nao | nenhum | terminal; retry usa novo package/chave |
| `VERIFYING` | qualquer | preservado | posterior | reservado para verificacao futura |
| `VERIFIED` | qualquer | preservado | posterior | reservado para storage/verificacao futura |
| `RESTORE_TEST_PENDING/PASSED/FAILED` | qualquer | preservado | posterior | fora do produto atual |
| `EXPIRED` | qualquer | preservado | posterior | retencao futura, nao operada |

Toda transicao usa update condicional pelo id, `sourceTenantId` e status de origem. Estados invalidos geram erro de dominio sanitizado. `FAILED` nao e reaberto.

Estados ativos: `PENDING`, `RUNNING`, `VERIFYING`. A migration confirma essa mesma lista na constraint parcial; nao ha contorno no service.

## 6. Idempotencia

Entrada interna: `sourceTenantId`, `idempotencyKey`, `requestedByActorId`, `requestedByActorType` e `correlationId` opcional. Nesta fase, somente `createdById` e a operacao fixa `SUPER_ADMIN_MANUAL` chegam ao modelo. A chave bruta nunca e persistida ou logada.

Hash canonico proposto: `SHA-256(version || "tenant-recovery-package" || SUPER_ADMIN_MANUAL || sourceTenantId || normalizedKey)`. A normalizacao rejeita chave vazia, aplica limite definido pelo contrato interno e evita transformacoes ambiguas. A comparacao do hash usa igualdade de bytes/hex de tamanho fixo.

Mesma chave, tenant e operacao retornam o package existente. Tenant diferente nao colide logicamente porque participa do hash e do filtro. Chave reutilizada apos `FAILED` retorna o package anterior; retry exige chave nova. Como nao ha campo de payload no schema, payload incompatível significa qualquer operacao diferente da operacao fixa ou qualquer version diferente: falha fechada, sem criar package. Se payload configuravel for aprovado no futuro, sera necessario persistir um digest versionado em migration separada.

## 7. Advisory lock

Usar `pg_advisory_xact_lock(bigint)` dentro da mesma transacao e QueryRunner. O namespace e constante e exclusivo do recovery. A chave sera derivada de `SHA-256(namespace || NUL || UUID canonico)` e dos primeiros 8 bytes interpretados como inteiro assinado de 64 bits. Isso evita dependencia de locale e de `hashtext()`; colisao teorica apenas serializa tenants distintos, sem misturar dados.

O lock nao e global, nao usa Redis e e liberado automaticamente em commit/rollback. O timeout deve respeitar o comportamento de lock/statement timeout existente e ser convertido para erro sanitizado `TENANT_RECOVERY_LOCK_TIMEOUT`, sem SQL ou tenant no retorno. A suite PostgreSQL deve usar duas conexoes para provar serializacao do mesmo tenant e independencia entre tenants.

## 8. Transacoes

### `createPendingPackage`

1. Abrir QueryRunner/transacao.
2. Adquirir advisory lock do `sourceTenantId`.
3. Buscar hash por tenant.
4. Se existir, retornar o package idempotente.
5. Buscar package ativo por tenant; se existir, rejeitar novo package.
6. Inserir `PENDING` com trigger fixa e hash.
7. Commit e retornar DTO imutavel.

### `claimPackage`

Adquirir lock; buscar por `packageId + sourceTenantId`; exigir `PENDING`; executar update condicional para `RUNNING` com `startedAt`; commit. Package de outro tenant e indistinguivel de inexistente para o erro externo.

### `markCompleted`

Buscar por package e tenant; exigir `RUNNING`; validar checksum, tamanho e contadores nao negativos; aceitar apenas metadata abstrata, sem acessar storage; atualizar `COMPLETED`, `completedAt`, componentes permitidos e limpar erro; commit.

### `markFailed`

Buscar por package e tenant; aceitar somente `RUNNING`; sanitizar codigo e mensagem com limites do modelo; atualizar `FAILED` e timestamp de conclusao/falha usando o campo disponivel; nunca persistir stack, SQL, caminho ou segredo; commit.

Nenhuma operacao consulta somente por `packageId`. Falha de qualquer etapa faz rollback e libera o lock.

## 9. Repository

Criar classe dedicada, sem decorator Nest no primeiro passo, instanciavel em testes e reutilizavel por futuro modulo. Pode usar `Repository<TenantRecoveryPackage>` e `QueryRunner.manager`/QueryBuilder controlado.

| Metodo | Filtro tenant | Transacao | Lock | Retorno |
|---|---|---|---|---|
| `findByIdForTenant` | obrigatorio | caller | caller | campos minimos |
| `findByIdempotencyHashForTenant` | obrigatorio | create | sim no service | package existente |
| `findActiveForTenant` | obrigatorio e status parcial | create | sim no service | package ativo |
| `createPending` | coluna e filtro explicitos | create | sim | entidade minima |
| `transitionStatus` | id + tenant + origem | caller | caller | affected/entidade |
| `markCompleted` | id + tenant + `RUNNING` | complete | lock se aplicavel | entidade minima |
| `markFailed` | id + tenant + origem | fail | lock se aplicavel | entidade minima |
| `hasActivePackageForTenant` | tenant + lista fixa | futuro delete | caller | boolean |

Nao usar `BaseTenantRepository` para esta entidade de controle de plataforma, mas manter filtro explicito em todos os metodos. Nao usar `findOne({ id })` sem tenant, raw SQL sem parametros ou header como autorizacao.

## 10. Service

`TenantRecoveryPackageLifecycleService` valida UUIDs, calcula hash, coordena transacoes, chama lock/repository, valida state machine, sanitiza erros e retorna DTO interno imutavel. Nao chama capture engine, filesystem, GCS, filas, restore, controller, tenant mutation, hard delete ou signed URL.

Um `tenant-recovery.module.ts` pode existir somente como organizacao futura, sem import no `AppModule`, sem provider runtime, listener, cron, queue ou novo env. A ausencia de registro garante que deploy automatico nao ativa comportamento.

## 11. Hard delete e audit trail

Hard delete fica fora do diff. A politica futura deve bloquear exclusao com package ativo, sem cancelar ou apagar package automaticamente. `sourceTenantId` e snapshot imutaveis devem sobreviver; `tenant_relation_id` pode se tornar nulo via `ON DELETE SET NULL`. `TenantDeletionService`, migration de hard delete e hooks nao serao alterados.

`AuditService` nao sera integrado no PR 1C. O contrato futuro deve usar eventos de plataforma, actor, tenant snapshot, packageId e correlationId sanitizados, sem FK destrutiva, stack, object path sensivel ou checksum completo quando isso facilitar enumeracao. A possibilidade de cascade historico em `audit_logs` e divida separada.

## 12. Runtime, infraestrutura e producao

Capture engine, artifact store local, verifier, manifest, serialization e registry existem, mas nao possuem caller runtime. `AppModule` nao importa tenant recovery. Nao ha endpoint, worker, scheduler, persistence caller, recovery queue ou GCS de recovery.

Existem BullMQ/Redis para jobs existentes e GCS compartilhado, mas nenhum sera usado no PR 1C. O GCS atual possui convencoes de URL publica incompatíveis com o contrato futuro de artefato privado e deve ser adaptado em PR posterior.

SSH para a Oracle VM nao estava disponivel (`Permission denied (publickey)`). Portanto, producao nao foi verificada diretamente: nao se afirma existencia da tabela, containers, memoria, volume ou commit implantado. Health publico respondeu banco, Redis, BullMQ, RLS e SMTP saudaveis, mas isso nao substitui acesso operacional. Nenhuma migration, build, banco ou alteracao de VM foi executada.

Gate futuro de ativacao: consistencia CI/migration, migration pelo deploy normal, confirmacao segura de tabela/indices, health normal e capacidade Redis antes do PR 1D. A VM documentada de 1 GB nao sera usada para build; imagens devem vir de CI/CD.

## 13. Testes unitarios

| Suite | Cenario | Banco real | Risco coberto |
|---|---|---|---|
| state machine | tres transicoes validas e invalidas | nao | estados impossiveis |
| terminalidade | `FAILED`/`COMPLETED` nao reabrem | nao | retry incorreto |
| idempotencia | mesma chave, tenant diferente, chave apos falha | nao | duplicacao/cross-tenant |
| payload | versao/operacao incompatibles falham | nao | hash ambigua |
| validation | UUID/tenant/package invalido | nao | entrada insegura |
| errors | sem stack, SQL, segredo ou tenant no erro | nao | vazamento de informacao |
| repository contract | todo metodo recebe e aplica tenant | mock aceitavel | consulta global |

## 14. Testes PostgreSQL

Usar PostgreSQL real, nunca SQLite como prova de concorrencia. Cobrir duas conexoes para o mesmo tenant, um unico ativo, advisory lock serializando criacao, tenants diferentes sem bloqueio, idempotencia concorrente, rollback liberando lock, claim unico, updates condicionados por estado, packageId cross-tenant rejeitado, indice parcial validado, rollback limpo e nenhuma escrita/leitura fora do package de teste. Nenhuma tabela de dominio deve ser alterada. Todos os dados de teste devem ser removidos.

Depois da implementacao, executar `npm run tenant:unsafe-check` no backend. Auditar qualquer ocorrencia de `queryRunner.query` para lock ou QueryBuilder; adicionar allowlist apenas com justificativa minima e especifica, nunca wildcard ou regra de diretorio.

## 15. Migration decision

**Sem migration para o escopo aprovado.** A tabela atual suporta a maquina, idempotencia por tenant, constraint de ativo, timestamps e erros sanitizados. A ausencia de `failedAt`, actor type, correlation persistida e payload digest nao bloqueia o PR porque nao existe caller runtime nem operacao configuravel nesta fase.

Se qualquer requisito futuro tornar esses campos obrigatorios, abrir migration separada com compatibilidade para colunas nullable/default, plano de rollback e confirmacao de producao. Nao criar migration dentro de 1C-C.

## 16. Arquivos previstos

| Arquivo | Novo/alterado | Objetivo | Risco |
|---|---|---|---|
| `backend/src/modulos/tenant-recovery/tenant-recovery-state-machine.ts` | novo | transicoes puras | regra incorreta |
| `.../tenant-recovery-idempotency.ts` | novo | normalizacao/hash | colisao/segredo |
| `.../tenant-recovery-package.repository.ts` | novo | consultas tenant-scoped | vazamento |
| `.../tenant-recovery-package-lifecycle.service.ts` | novo | transacoes e contrato | efeito colateral |
| `.../tenant-recovery.module.ts` | opcional novo | organizacao sem runtime | registro acidental |
| `.../tests/*.spec.ts` | novos | testes unitarios | cobertura incompleta |
| `backend/test/integration/tenant-recovery-package-lifecycle.postgres.spec.ts` | novo | concorrencia real | ambiente de teste |
| documento desta sessao | novo | contrato e plano | nenhuma execucao |

Nao alterar `AppModule`, frontend, queues, GCS, compose, workflow, `TenantDeletionService`, `PaymentTransaction`, `backup_export`, entity ou migration sem gate adicional.

## 17. Ordem de implementacao

1. **1C-C1** - state machine e idempotencia puras; testes direcionados.
2. **1C-C2** - repository tenant-scoped; testes de filtros e erros.
3. **1C-C3** - lifecycle service e transacoes; testes unitarios.
4. **1C-C4** - advisory lock PostgreSQL; testes de chave e timeout.
5. **1C-C5** - integracao PostgreSQL e concorrencia; cleanup rigoroso.
6. **1C-C6** - revisao Serena/Graphify e tenant unsafe checker.
7. **1C-C7** - commit, Draft PR e CI, somente apos gate humano.
8. **1C-C8** - revisao final, merge e operacao posterior.

Cada microexecucao deve ter diff pequeno, testes direcionados, nenhum registro runtime e nenhuma alteracao de producao.

## 18. Riscos e rollback

Riscos principais: filtro tenant ausente, colisao de lock, corrida entre idempotencia e constraint, erro de transicao, sanitizacao insuficiente, dependencia acidental de Nest runtime e confusao entre registry de recovery e documentacao antiga. Mitigacoes: filtros obrigatorios, constraint existente, lock transacional, updates condicionais, testes PostgreSQL, checker unsafe e revisao semantica.

Como o PR nao registra runtime nem altera schema, rollback operacional e a remocao/reversao dos arquivos novos antes de qualquer caller. Se uma migration vier a ser necessaria, ela deve ter PR separado, compatibilidade e plano de rollback aprovado. Nenhum rollback deve usar reset no principal.

## 19. Gates para microexecucoes futuras

- schema e constraint conferidos;
- state machine sem estados novos;
- hash sem chave bruta;
- todo repository recebe tenant;
- advisory lock no mesmo QueryRunner;
- sem caller runtime/AppModule;
- sem captura, Redis, GCS, fila, hard delete ou migration;
- unit e PostgreSQL tests definidos e executados na etapa correspondente;
- `tenant:unsafe-check` auditado;
- Serena/Graphify revisados;
- diff final limitado ao escopo aprovado;
- nenhum commit/push antes de aprovacao.

## 20. Decisao final

**PR 1C - CONTRATO TECNICO DEFINIDO; AUTORIZADO PARA MICROEXECUCAO 1C-C1.**

O schema atual e suficiente para o PACKAGE LIFECYCLE FOUNDATION sem migration. A constraint de package ativo coincide com `PENDING`, `RUNNING` e `VERIFYING`; a state machine operacional e inequivoca; idempotencia, advisory lock, repository e testes estao definidos. O PR continua sem runtime registration, sem producao e sem qualquer integracao de captura.

Nenhum codigo foi criado nesta microexecucao; nenhuma migration, alteracao de `AppModule`, endpoint, fila, GCS, commit, push ou producao foi realizada.
