# OP78 — Pacote de execução do rollout

Este pacote prepara a atualização da instalação produtiva identificada em 30/12/2026 (`00f2bd98636c2812000d9803f950838731ddd51d`) para a main candidata atualmente em `411987a3e8711cf321f93e3a0b888fb8a89f125c`. Ele não autoriza deploy nem restore produtivo. O Gate de backup pré-atualização e rollback em [`OP74_PRE_UPDATE_BACKUP_ROLLBACK_GATE.md`](./OP74_PRE_UPDATE_BACKUP_ROLLBACK_GATE.md) continua obrigatório.

## Identidade observada

Coleta somente leitura pelo workflow `Production Runtime Identity — Read Only`, run `52810091953`, em 30/12/2026:

| Campo | Valor observado |
|---|---|
| Cor/container ativo | `blue` / `pub-backend-blue` |
| Commit do release registrado | `00f2bd98636c2812000d9803f950838731ddd51d` |
| HEAD do checkout da VM | `00f2bd98636c2812000d9803f950838731ddd51d` |
| Tag da imagem | `pub-backend:latest` |
| ID imutável da imagem | `sha256:b1f75a95d6a0c75c8344054b9d85ced262d28ceef6ed55e1c982ece9f027ec34` |
| Criada / registrada como implantada | `2026-08-23T02:15:23.707296994Z` / `2026-08-23T02:20:39Z` |
| Health local / externo | HTTP 200 / HTTP 200 |
| Revision label OCI | ausente |
| Readiness detalhada | não coletada pelo workflow; motivo `SKIPPED_NON_READ_ONLY_ENDPOINT` |

Não inferir a origem/digest do frontend hospedado deste resultado. Capturar o deployment ID/SHA do frontend pelo provedor no momento da janela e confirmar correspondência com a candidata. A identificação acima é observação de 30/12, não uma constante; repetir apenas a coleta read-only imediatamente antes da janela para detectar deriva.

## Candidata e migrations

- Main/candidata corrente: `411987a3e8711cf321f93e3a0b888fb8a89f125c` (PR #740 e #741 integradas; os checks aplicáveis à candidata #729 passaram antes; não repetir esses checks sem delta relevante).
- O Compose micro injeta `.env.runtime` no serviço backend via `env_file`; `.env.runtime.example` agora reserva `TENANT_RECOVERY_GCS_BUCKET_NAME` e `TENANT_RECOVERY_GCS_KMS_KEY` vazios. Preencher somente após a sondagem GCS aprovada; não editar `.env.runtime` produtivo nem reiniciar container nesta preparação.
- Imagens de rollout devem ser referidas por digest imutável obtido no build/release candidato; `latest` não é identidade suficiente.
- O diff entre o release observado e a candidata então certificada contém 17 paths de migration: uma alteração em `1745520000000-EnableRowLevelSecurity.ts` e 16 adições: `1752700000000-ActivateLegalVersions11.ts`, `1795130000000-CreateTenantRecoveryMaintenance.ts`, `1795140000000-CreateTenantRecoveryPoints.ts`, `1797379200000-AddComandaDataFechamento.ts`, `1797379300000-EnableCookiePreferencesTenantRls.ts`, `1797984000000-AddAuthorizedPaymentRenewalIdempotency.ts`, `1798500000000-EnableLegalAcceptancesTenantRls.ts`, `1798500000001-EnableMedalhaGarconsTenantRls.ts`, `1798500000002-EnableRetiradasItensTenantRls.ts`, `1798500000003-CreateTenantBackupScheduleState.ts`, `1798500000004-AddExpiredTenantRecoveryPointState.ts`, `1798500000005-CreateTenantRestoreRequests.ts`, `1798500000006-AddTenantRestoreExecutionClaims.ts`, `1798500000007-AddTenantRestoreExecutionActorEmail.ts`, `1799000000000-AddTenantRecoveryWriteFence.ts` e `1799010000000-RestrictTenantRecoveryRestoreRole.ts`. PR #741 adiciona somente a sondagem operacional, sem migration. Antes da janela, repetir `git diff --name-status 00f2bd98636c2812000d9803f950838731ddd51d..411987a3e8711cf321f93e3a0b888fb8a89f125c -- backend/src/database/migrations` e registrar o resultado como evidência.
- `1799000000000-AddTenantRecoveryWriteFence.down()` remove triggers/funções de fencing; `1799010000000-RestrictTenantRecoveryRestoreRole.down()` é no-op. Rollback Blue-Green troca o código e não executa `down()`. Não executar manualmente `down()` como rollback, pois isso removeria o fence; qualquer reversão de schema exige plano independente aprovado de recuperação de dados/forward fix.
- Estado atual de GCS/backup: **NO-GO / NÃO VERIFICADO**. A identidade do runtime de aplicação foi observada, mas bucket privado, CMEK, permissões de recuperação, cópia offsite e backup C3 íntegro não foram verificados. Não anunciar backup operacional nem avançar o gate #497 até haver evidência externa correlacionada e o owner aprovar custos/infraestrutura, se necessários.
- O pipeline Blue-Green executa migrations durante startup do candidato contra o schema compartilhado; trocar a cor não reverte schema. Só avançar depois de verificar as migrations no diff e confirmar compatibilidade do código anterior com schema pós-migration. Se não houver compatibilidade, abortar antes do cutover e preparar forward-fix/recuperação de dados em ambiente sintético.

## Sequência autorizada para a janela

1. Owner confirma, em uma única decisão, janela, responsável pelo cutover e substituto de rollback, e autoriza explicitamente o deploy produtivo. Sem essa decisão, parar após a preparação.
2. Coordenador executa o workflow read-only `Production Runtime Identity — Read Only`; guardar run URL/JSON privado. Exigir health 200, identidade imutável e consistência entre cor ativa, container, image ID e metadados do release.
3. Capturar registro pré-atualização: UTC, commit e deployment IDs atuais, active color/container/image ID, digest dos artefatos candidatos, versão/configuração sem valores secretos, banco/schema alvo, lista ordenada de migrations e run IDs de checks.
4. Acionar apenas o mecanismo operacional aprovado de backup C3 (`scripts/backup.sh`) para banco e arquivos/objetos. Registrar backup ID, origem, destino, hora UTC, tamanho, checksum/manifest e verificação de integridade; registrar cópia offsite e checksum de destino. Correlacionar banco e objetos ao mesmo release/instante. Se qualquer cobertura, checksum, identidade de origem ou cópia offsite estiver ausente, **NO-GO**.
5. Confirmar retenção protegida durante a janela e fazer revisão final do diff de migrations/compatibilidade. Não executar restore em produção como validação.
6. Após GO do owner, disparar `.github/workflows/ci.yml` via `workflow_dispatch` com `deploy_strategy=blue-green`, na ref `main`, conferindo antes que a ref resolva exatamente para o SHA aprovado. O workflow prepara a imagem e chama `scripts/deploy-blue-green.sh`; não executar build/instalação na VM.
7. O workflow valida health/readiness no candidato, alterna Nginx e executa health externo. Um sucesso exige commit/digest esperado, cor nova ativa, `/health` e `/health/ready` locais e externos em 200 e nenhum erro operacional observado.
8. Executar smoke pontual pós-deploy: health/readiness externo, autenticação do operador de suporte, leitura do painel SUPER_ADMIN de backup/status, listagem do tenant sintético/fixture aprovada sem restore, e uma operação comum curta da DEMO apenas se fizer parte da janela. Não repetir homologação integral da DEMO.
9. Anexar ao pacote o run de deploy, release metadata pós-cutover, checks de health e resultado do smoke. Manter a cor anterior e os artefatos do backup protegidos até encerramento formal da janela.

## Abortagem e rollback

Abortar/acionar rollback se o candidato não ficar healthy/ready, cor/Nginx/image digest divergir, migration falhar, health/readiness externo deixar de retornar 200, smoke delimitado falhar, ou houver indício de corrupção/perda de integridade. Usar o caminho do workflow que chama `scripts/rollback-global.sh --force`, validar a cor anterior, readiness local e health/readiness externo. Registrar hora, sinal, release/digest antes/depois e run IDs.

Rollback de código não desfaz migrations. Se o código anterior não for compatível com schema posterior, não fazer troca de cor isolada: manter a decisão de rollback bloqueada e seguir o plano de forward-fix/recuperação de dados aprovado. Backup pré-update não autoriza restore; restore produtivo continua exigindo autorização específica.

## Evidência sintética reutilizável de PG17

O run `52810552488` publicou o artifact `op63-synthetic-restore-measurements` (SHA-256 `dc650d0c5ade7ef3132e88658950bccbb447da6fcc6d52cef18b9615d780a0b7`). Nesse exercício sintético, o catálogo reportou 53 tabelas públicas, 1 sequência e 5 linhas. Métricas medidas: RPO sintético 233 ms, restore RTO 1006 ms, replay 779 ms e replay repetido para o mesmo alvo 954 ms. Isso é evidência reutilizável do mecanismo e dos cenários cobertos naquele run; não representa RPO/RTO contratual nem cobre GCS, cópia offsite ou recuperação operacional completa. Portanto, não conclui #497 nem satisfaz o gate de backup pré-atualização desta janela.

## Decisão única do owner

Na reunião da janela, agrupar apenas estas decisões:

1. Aprovar/recusar o rollout produtivo de `411987a3e8711cf321f93e3a0b888fb8a89f125c`, com janela e responsáveis nomeados.
2. Aprovar/recusar os artefatos específicos de backup pré-update e offsite depois de apresentados os IDs, checksums, cobertura de objetos, ACL de recuperação e prova de integridade; não há autorização para restore.
3. Se a frente GCS confirmar que não há bucket privado/CMEK/identidade IAM compatíveis existentes, decidir uma única proposta mínima de recurso/custos apresentada pelo agente de infraestrutura antes de qualquer criação ou contratação.

Sem esses dados preenchidos e aprovados, o estado permanece **PREPARADO / NO-GO**, sem anúncio de backup operacional.
