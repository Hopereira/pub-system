# OP78 — Pacote de execução do rollout

Este pacote prepara a atualização da instalação produtiva identificada em 30/12/2026 (`00f2bd98636c2812000d9803f950838731ddd51d`). A main-base observada é `7fcbed2ea52b8b539b4a72f07bb25cf6539688cf`; a imagem final e seu digest imutável só serão conhecidos depois que este gate entrar na main e o workflow aprovado construir a candidata. O owner autorizou o rollout Blue-Green condicionado aos gates descritos aqui; não é necessária nova autorização para este mesmo rollout. O Gate de backup pré-atualização e rollback em [`OP74_PRE_UPDATE_BACKUP_ROLLBACK_GATE.md`](./OP74_PRE_UPDATE_BACKUP_ROLLBACK_GATE.md) continua obrigatório.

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

- Main-base anterior a este pacote: `7fcbed2ea52b8b539b4a72f07bb25cf6539688cf` (PRs #742–#746 integradas). Check runs observados nessa main: backend lint/build/test/migrations e Multi-Tenant Isolation success em `52858984953`, PostgreSQL 17 synthetic backup restore success em `52858984937`, Security Audit e E2E public smoke success em `52858984953`. Este PR ainda precisa de seus próprios checks; após merge, registrar o SHA final da main e o digest do workflow candidato.
- O deploy Blue-Green produtivo usa `scripts/update-env-safe.py` para atualizar o `.env` canônico e renderiza uma projeção runtime passada a `docker run --env-file`. O `.env.runtime.example` não configura esse caminho. A allowlist atual do updater ainda não aceita os três nomes de recovery; esse delta de rollout precisa integrar antes de configurar. Depois da probe, mapear os valores confirmados por variáveis GitHub Actions não-secretas para `TENANT_RECOVERY_GCS_BUCKET_NAME`, `TENANT_RECOVERY_GCS_KMS_KEY` e `GLOBAL_BACKUP_GCS_WRITE_ENABLED`. O runtime observado estava sem bucket/key. Habilitar a flag somente após o teste real sintético de escrita/leitura/recuperação.
- Imagens de rollout devem ser referidas por digest imutável obtido no build/release candidato; `latest` não é identidade suficiente. O SHA `7fcbed2` e a identidade observada do deployment anterior não substituem o SHA/digest pós-merge.
- O pacote de rollout toma como base a main `7fcbed2ea52b8b539b4a72f07bb25cf6539688cf`; confirmar somente o delta final da main antes da janela. Nenhuma migration `down()` faz parte do rollback Blue-Green.
- No commit SHA `7fcbed2ea52b8b539b4a72f07bb25cf6539688cf`, o diff exato contra `00f2bd98636c2812000d9803f950838731ddd51d` tem 17 paths: `1745520000000-EnableRowLevelSecurity` (alteração apenas de export para prova, sem SQL novo) e 16 migrations novas: `1752700000000-ActivateLegalVersions11`; `1795130000000-CreateTenantRecoveryMaintenance`; `1795140000000-CreateTenantRecoveryPoints`; `1797379200000-AddComandaDataFechamento`; `1797379300000-EnableCookiePreferencesTenantRls`; `1797984000000-AddAuthorizedPaymentRenewalIdempotency`; `1798500000000-EnableLegalAcceptancesTenantRls`; `1798500000001-EnableMedalhaGarconsTenantRls`; `1798500000002-EnableRetiradasItensTenantRls`; `1798500000003-CreateTenantBackupScheduleState`; `1798500000004-AddExpiredTenantRecoveryPointState`; `1798500000005-CreateTenantRestoreRequests`; `1798500000006-AddTenantRestoreExecutionClaims`; `1798500000007-AddTenantRestoreExecutionActorEmail`; `1799000000000-AddTenantRecoveryWriteFence`; `1799010000000-RestrictTenantRecoveryRestoreRole`. Nenhum `up()` remove coluna/tabela; `dataFechamento` é nullable e recovery tables/fields são aditivos. Os checks existentes em `7fcbed2` — Backend (lint/build/test/migrations), PostgreSQL 17 sintético e Multi-Tenant Isolation — passaram, mas não executam fluxos da imagem `00f2bd98` contra o schema novo. A janela agora exige a verificação real pós-migration de health e readiness do container ativo antes de iniciar a candidata; isso comprova apenas sobrevivência operacional mínima, não toda compatibilidade RLS ou caminho de cobrança. RLS em `1797379300`/`1798500000-2`, índice único de renovação em `1797984000` e fencing/privileges em `1799000000`/`1799010000` ainda têm semântica específica sem teste do binário antigo. O workflow só permite rollback de código quando o marcador `previous_code_health_readiness_after_migrations=true` foi produzido depois dessa verificação. Não chamar `down()`.
- `1799000000000-AddTenantRecoveryWriteFence.down()` remove triggers/funções de fencing; `1799010000000-RestrictTenantRecoveryRestoreRole.down()` é no-op. Rollback Blue-Green troca o código e não executa `down()`. Não executar manualmente `down()` como rollback, pois isso removeria o fence; qualquer reversão de schema exige plano independente aprovado de recuperação de dados/forward fix.
- Estado atual de GCS/backup: **NO-GO até resolver acesso efetivo**. A probe `52832610999` identificou a identidade do runtime `media-uploader-pub@onyx-eye-457800-g5.iam.gserviceaccount.com`, encontrou ambas as variáveis ausentes e recebeu HTTP 403 ao tentar ler metadata do bucket. O owner confirmou o bucket existente; o 403 classifica acesso insuficiente, não bucket inexistente. A CMEK exata e permissões de objeto não foram lidas. A probe não gravou objetos. O gate só pode avançar após a leitura de metadata/CMEK, permissão efetiva para objetos, teste real sintético no bucket privado e restore isolado com checksum. Não anunciar backup GCS operacional antes disso.
- O pipeline Blue-Green executa migrations durante startup do candidato contra o schema compartilhado; trocar a cor não reverte schema. Só avançar depois de verificar as migrations no diff e confirmar compatibilidade do código anterior com schema pós-migration. Se não houver compatibilidade, abortar antes do cutover e preparar forward-fix/recuperação de dados em ambiente sintético.

## Sequência autorizada para a janela

1. Usar a autorização executiva já concedida pelo owner para o rollout condicionado. Registrar janela, operador do cutover e substituto de rollback no runbook da janela; não pedir nova autorização para o mesmo rollout.
2. Coordenador executa o workflow read-only `Production Runtime Identity — Read Only`; guardar run URL/JSON privado. Exigir health 200, identidade imutável e consistência entre cor ativa, container, image ID e metadados do release.
3. Capturar registro pré-atualização: UTC, commit e deployment IDs atuais, active color/container/image ID, digest dos artefatos candidatos, versão/configuração sem valores secretos, banco/schema alvo, lista ordenada de migrations e run IDs de checks.
4. Depois que GCS estiver autorizado pelo probe e o exercício sintético passar, acionar o workflow Blue-Green aprovado. Antes de migrations ou troca de cor, `scripts/deploy-blue-green.sh` exige as variáveis de archive na projeção runtime e executa `pub-backend:<sha> backup-c3` como container one-shot na rede `pub-network`, com a projeção runtime, o volume `/backups` e a credencial GCS read-only já usados pelo backend. O CLI verifica primeiro, com `to_regclass`, a presença de `backup_records`, `backup_validation_events`, `backup_coverage_batches` e `backup_coverage_memberships`; ele não executa migrations. O gate exige C3 verificado, artefato local e sidecar `.sha256` com hash recalculado, archive publicado no prefixo correlacionado ao `backupRunId`, manifesto e `checksums.json` relidos e validados, todos os objetos baixados em stream e conferidos por tamanho/SHA-256, bucket protegido, CMEK do bucket e CMEK de cada objeto. Falha em qualquer etapa encerra o deploy antes de migration/cutover e preserva o último backup válido. Guardar privadamente o JSON `C3_BACKUP_RESULT`, caminho do `.sql.gz` e `.sha256`, prefixo/manifest hash, contagem de objetos e run do workflow; não copiar dados/segredos para logs públicos. O archive é uma cópia de banco e dos objetos de mídia visíveis ao runtime no momento do inventário; divergência, ausência de cobertura ou falha de leitura offsite é **NO-GO**.
5. Confirmar retenção protegida durante a janela e fazer revisão final do diff de migrations/compatibilidade. Não executar restore em produção como validação.
6. Com os gates técnicos aprovados, disparar `.github/workflows/ci.yml` via `workflow_dispatch` com `deploy_strategy=blue-green`, na ref `main`, conferindo antes que a ref resolva para a candidata de aplicação aprovada (documentação pode acrescentar commits sem alterar o artefato). A autorização do owner já cobre este rollout. O workflow prepara a imagem e chama `scripts/deploy-blue-green.sh`; não executar build/instalação na VM.
7. O workflow valida health/readiness no candidato, alterna Nginx e executa health externo. Um sucesso exige commit/digest esperado, cor nova ativa, `/health` e `/health/ready` locais e externos em 200 e nenhum erro operacional observado.
8. Executar smoke pontual pós-deploy: health/readiness externo, autenticação do operador de suporte, leitura do painel SUPER_ADMIN de backup/status, listagem do tenant sintético/fixture aprovada sem restore, e uma operação comum curta da DEMO apenas se fizer parte da janela. Não repetir homologação integral da DEMO.
9. Anexar ao pacote o run de deploy, release metadata pós-cutover, checks de health e resultado do smoke. Manter a cor anterior e os artefatos do backup protegidos até encerramento formal da janela.

### Gate automatizado antes de migrations

O comando efetivo ocorre dentro do script Blue-Green após carregar a imagem candidata e renderizar/validar a projeção runtime, antes de remover candidate parado ou executar `migrate`:

```sh
docker run --rm \
  --env-file "$DOCKER_ENV_FILE" \
  -e DB_HOST=postgres -e DB_PORT=5432 -e NODE_ENV=production \
  -v "$GCS_CREDENTIALS_HOST_PATH:/app/gcs-credentials.json:ro" \
  -v "$HOME/pub-system/backups:/backups" -e BACKUP_DIR=/backups \
  --network pub-network \
  "pub-backend:$IMAGE_TAG" backup-c3
```

O entrypoint não aceita credenciais de migration nesse modo. A verificação estrita só é ativada nesse one-shot; backups C3 existentes sem essa opção conservam o comportamento atual. O status `VERIFIED` só é retornado depois de comparar o manifesto e `checksums.json`, reler e conferir todos os objetos do archive e verificar a CMEK efetiva. O script também recalcula o SHA-256 local e confere o sidecar. A saída de sucesso deve conter `c3Verified: true`, IDs de run/batch, `globalArchiveVerification.status: VERIFIED`, hashes de manifesto/checksums e `kmsProtected: true`; nenhum desses valores isolados substitui os arquivos privados de evidência.

Se o gate de C3 falhar, o script encerra antes de `migrate`; o operador não deve executar migration manualmente. Após migrations e antes da candidata, o script consulta `/health` e `/health/ready` no container da versão ativa, na porta local da cor atual. Ambos precisam passar para gravar `previous-code-health-readiness-after-migrations=true`; caso contrário, aborta sem iniciar candidata nem trocar tráfego. O workflow exige esse output, além da confirmação de que a cor mudou, antes de executar rollback de código após falha de cutover/smoke. Essa prova é operacional mínima e não exercita fluxos específicos de RLS/cobrança. Nenhuma migration `down()` ou restore produtivo faz parte do rollback. Smoke pós-deploy fica limitado aos checks locais/externos `/health` e `/health/ready`, leitura do painel SUPER_ADMIN de backup/status e uma operação curta da DEMO, sem restore produtivo.

## Abortagem e rollback

Abortar/acionar rollback se o candidato não ficar healthy/ready, cor/Nginx/image digest divergir, migration falhar, health/readiness externo deixar de retornar 200, smoke delimitado falhar, ou houver indício de corrupção/perda de integridade. Usar o caminho do workflow que chama `scripts/rollback-global.sh --force`, validar a cor anterior, readiness local e health/readiness externo. Registrar hora, sinal, release/digest antes/depois e run IDs.

Rollback de código não desfaz migrations. Se o código anterior não for compatível com schema posterior, não fazer troca de cor isolada: manter a decisão de rollback bloqueada e seguir o plano de forward-fix/recuperação de dados aprovado. Backup pré-update não autoriza restore; restore produtivo continua exigindo autorização específica.

## Evidência sintética reutilizável de PG17

O run `52810552488` publicou o artifact `op63-synthetic-restore-measurements` (SHA-256 `dc650d0c5ade7ef3132e88658950bccbb447da6fcc6d52cef18b9615d780a0b7`). Nesse exercício sintético, o catálogo reportou 53 tabelas públicas, 1 sequência e 5 linhas. Métricas medidas: RPO sintético 233 ms, restore RTO 1006 ms, replay 779 ms e replay repetido para o mesmo alvo 954 ms. Isso é evidência reutilizável do mecanismo e dos cenários cobertos naquele run; não representa RPO/RTO contratual nem cobre GCS, cópia offsite ou recuperação operacional completa. Portanto, não conclui #497 nem satisfaz o gate de backup pré-atualização desta janela.

## Estado de autorização e bloqueio de acesso

- Autorização de rollout: concedida pelo owner para este Blue-Green, condicionada a CI/PG17 final verdes, backup pré-atualização recuperável, verificação GCS sintética e gates de segurança. Não há nova decisão de custo ou infraestrutura; nenhum recurso pago será criado.
- Ação externa de IAM: corrigir o acesso negado da identidade runtime ao bucket privado pelo procedimento autorizado. Solicitação exata: binding bucket-scoped para `media-uploader-pub@onyx-eye-457800-g5.iam.gserviceaccount.com`, com `storage.buckets.get`, `storage.buckets.getIamPolicy`, `storage.objects.create`, `storage.objects.get`, `storage.objects.list`, `storage.objects.update` e `storage.objects.delete`; sem `storage.buckets.setIamPolicy` nem `storage.buckets.delete`. Depois disso, rerun da probe read-only e exercício sintético. Também integrar o delta do updater Blue-Green para permitir a configuração segura dos três nomes antes de rollout.
- Enquanto o acesso estiver em 403 ou as variáveis estiverem ausentes, o estado permanece **PREPARADO / NO-GO para backup offsite e rollout**, preservando a produção atual.
