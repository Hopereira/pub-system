# Tenant Recovery Package — contrato PR 1A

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
