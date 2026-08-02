# Tenant Recovery Package — contrato PR 1A e motor local PR 1B

Este documento define somente o contrato e a cobertura estrutural. Não existe captura, upload, restore, fila, endpoint ou UI neste PR.

## Relação com o tenant

`sourceTenantId` é obrigatório, imutável e não possui FK: preserva a identidade histórica após hard delete. `tenantRelationId` é uma relação opcional para `tenants(id)` com `ON DELETE SET NULL`. Assim, o registro sobrevive à remoção do tenant sem bloquear permanentemente o hard delete.

No contrato futuro de captura, `Subscription.tenantId` preserva a referência interna para `Tenant`. Apenas atributos comerciais históricos e referências externas redigidas usam snapshots de referência; `PaymentTransaction.subscriptionId` também permanece uma referência interna preservada.

`createdById` é somente informativo, sem FK e sem cascade. `tenantSnapshot`, quando futuramente preenchido, é mínimo e sanitizado; nunca contém credenciais, tokens, configurações de pagamento, secrets ou payloads privados.

## Limites declarados

- `backup_export` continua sendo exportação manual JSON e não autoriza este pacote.
- Não há backup técnico por tenant, restore seletivo, restore test por tenant ou cobertura de arquivos de negócio.
- O manifesto tipado declara `packageArtifactStorage.stored=false`, `tenantBusinessFiles.included=false`, `productionRestore=false` e `isolatedRestoreTest=false` até os PRs posteriores.

## Registry

O registry é a fonte de verdade para classificação, escopo, dependências, redaction e exclusões das entidades TypeORM. O teste estrutural falha se uma entidade persistida não possuir entrada explícita.

## Motor local de captura (PR 1B)

O motor usa `QueryRunner` dedicado, `REPEATABLE READ` e `SET TRANSACTION READ ONLY` como primeiro comando após a abertura da transação. Toda leitura ocorre via `queryRunner.manager`, com paginação keyset pela chave primária física e sem `OFFSET`. Estratégias indiretas não implementadas falham fechadas.

Cada entidade incluída possui política explícita por coluna (`CAPTURE`, `REDACT`, `EXCLUDE` ou `SNAPSHOT`); não existe captura implícita. Valores binários, circulares, relações lazy e campos não classificados são bloqueados. Tokens, hashes, segredos, configuração de pagamento, metadata/payloads não classificados, URLs assinadas e chaves brutas de idempotência não são serializados.

O formato local é `database/<tabela>.jsonl.gz`, com JSONL determinístico, gzip sem timestamp variável, SHA-256 dos bytes comprimidos, `checksums.sha256` e `manifest.json` materializado por último. `artifactMaterializedLocally=true` é apenas a evidência do workspace temporário; `packageArtifactStorage.stored` continua `false`. O workspace usa diretório temporário, paths internos fixos, rename atômico e limpeza idempotente.

O adaptador deste PR é estritamente local/de teste. Não usa bucket, GCS, URL pública, endpoint, fila, worker, scheduler, restore ou acesso à produção. A verificação valida manifesto, checksums, tamanho, arquivos ausentes, caminhos inseguros e artefatos adicionais; ela não declara recuperabilidade ou restore.
