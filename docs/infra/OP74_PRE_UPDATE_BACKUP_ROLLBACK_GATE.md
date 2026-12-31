# OP74 — Gate de backup pré-atualização e rollback

Este gate complementa [`backup-e-restore.md`](./backup-e-restore.md), o runbook local da #497 preservado no commit `cffd4a71`, e a certificação histórica Gate 6 (`CLOSED / RESULT A`). Não substitui nem repete as provas de Gate 6. O gate controla a atualização de uma candidata: sem evidências completas, a decisão é **NO-GO**.

## Escopo e proteção

- Aplicar somente a uma atualização produtiva autorizada. Este documento não autoriza deploy, restore ou acesso ao ambiente produtivo.
- Preservar a funcionalidade em produção e os backups existentes. Não executar limpeza ou retenção neste gate.
- Registrar evidências em localização privada e com acesso restrito. Não incluir credenciais, dados de clientes, conteúdo de backup ou identificadores sensíveis nos logs/relatório público.
- Distinguir rollback Blue-Green de aplicação de recuperação de banco e objetos. `scripts/rollback-global.sh` restaura a cor anterior da aplicação; por si só não reverte migrations, arquivos, objetos nem eventos financeiros.

## Registro obrigatório antes de cutover

Preencher e anexar evidência verificável para cada item. Valores ausentes ou não correlacionáveis produzem **NO-GO**; não aceitar apenas status `success`, tamanho de arquivo ou existência de snapshot.

| Controle | Evidência exigida | Resultado |
|---|---|---|
| Autorização e responsáveis | Ação de atualização autorizada; responsável nominal pelo cutover; responsável nominal e substituto para declarar/operar rollback; canal de decisão e janela | PENDENTE |
| Candidata | SHA/commit e digest imutável dos artefatos backend/frontend; versão de configuração sem segredos; plano de cutover e health/business checks delimitados | PENDENTE |
| Banco pré-atualização | Artefato/ID de backup, instante UTC, origem, destino, formato, tamanho e SHA-256; validação de integridade/catálogo; vínculo inequívoco com a instância/schema e o release atual | PENDENTE |
| Arquivos e objetos | Inventário de buckets/volumes/objetos cobertos, snapshot ou manifest correlacionado, contagens e checksums por objeto ou manifesto; exclusões explicitadas e justificadas | PENDENTE |
| Cópia offsite | Localização/identificador fora do domínio de falha primário, confirmação de cópia concluída, checksum de destino igual ao de origem, ACL/acesso de recuperação e responsável | PENDENTE |
| Migrations | Lista ordenada das migrations candidatas; classificação reversível/irreversível; compatibilidade do código anterior com schema pós-atualização; procedimento de forward-fix ou recuperação de dados para migrations sem downgrade seguro | PENDENTE |
| Retenção e recuperação | Janela de preservação aprovada para os artefatos deste cutover, localização de retenção e prova de que nenhuma política automática os removerá durante a janela | PENDENTE |
| Critérios de cutover | Critérios objetivos de sucesso e abortagem, health técnico e jornada de negócio relevante; observador responsável; limite de decisão | PENDENTE |
| Critérios de rollback | Sinal que aciona rollback, tempo de decisão, artefato/digest anterior disponível, procedimento Blue-Green, tratamento de schema/dados/objetos e reconciliação de ledger quando aplicável | PENDENTE |

## Sequência

1. Reunir e correlacionar manifestos/checksums do banco e dos arquivos/objetos para a mesma janela e origem. Confirmar a cópia offsite e permissões necessárias para recuperação.
2. Comparar schema e migrations da candidata com o release atual. Confirmar que a volta da aplicação pode operar com o schema resultante; se não puder, escrever e aprovar plano compatível de recuperação de dados. Não considerar troca de imagem como rollback completo.
3. Confirmar responsáveis, autorização, retenção da janela e critérios de cutover/abortagem. Os registros da tabela devem deixar de estar `PENDENTE` com evidências privadas anexadas.
4. Antes da atualização, usar o gate C3 one-shot embutido em `scripts/deploy-blue-green.sh`. Ele roda a imagem candidata antes de migrations/cutover, chama o coordinator C3 com archive obrigatório, exige schema C3 preexistente sem migrá-lo, valida arquivo e sidecar locais e relê/verifica manifesto, checksums, objetos e CMEK no GCS. Guardar os identificadores e hashes em evidência privada. Não improvisar `pg_dump` paralelo como substituto da cobertura C3 nem inferir que a existência do artefato local prova a cópia offsite.
5. Só após decisão **GO** neste gate, executar a atualização dentro da autorização separada. Observar os critérios de saúde técnica e de negócio. A troca automática para a cor anterior só pode ocorrer após provar compatibilidade do binário anterior com o schema pós-migration. Sem essa prova, manter o step de rollback automático pós-cutover desativado e fazer forward-fix; não executar `down()` nem restore produtivo. Registrar resultado e reconciliação.

## NO-GO automático

Bloquear o cutover se qualquer evidência estiver ausente, não corresponder à candidata/origem, falhar checksum/integridade, faltar cópia offsite confirmada, não houver compatibilidade/procedimento de migrations, houver dúvida sobre escopo de objetos, ou não estiverem definidos autorização e responsáveis. Não tentar reparar a lacuna executando restore em produção. Preservar os artefatos e escalar a lacuna para resolução em ambiente não produtivo ou mediante autorização operacional específica.

## Limites

O gate registra prontidão do backup para uma atualização específica, não certifica sozinho RPO/RTO contratual, cobertura de todos os tenants, replay operacional, frequência/retenção comercial por plano, nem recuperação individual por tenant. Valores de frequência, retenção e capacidade devem vir da política contratual/configuração aprovada; este checklist não define números. Gate 6 continua preservado e não deve ser repetido por este procedimento.

## Evidência OP78-R — 2026-12-31

- Prova GCS sintética `53010605615` passou upload, metadata/CMEK, checksum/readback, restore seletivo A/B em PostgreSQL 17 e cleanup independente por geração exata. Soft-delete observado: 604.800 segundos.
- `GLOBAL_BACKUP_GCS_WRITE_ENABLED=true`, verificado após o resultado sintético. Não há ainda recibo de backup global C3 nem evidência de execução dos objetos/offsite na janela pré-atualização.
- Runtime identity `53015157039` passou: commit ativo `00f2bd98636c2812000d9803f950838731ddd51d`, imagem identificada por digest, container saudável e health local/externo 200. Main candidata atual `c1a2d0119895a8fe9ed67e2100da42948f3fe9cd` ainda não foi implantada.
- Diagnóstico read-only de backup `53015630106` foi `AUDIT_UNAVAILABLE` por `DOCKER_DAEMON_TIMEOUT`; não produziu evidência de recibo/arquivo/manifesto e não substitui C3.
- Todos os controles da tabela acima permanecem `PENDENTE` até que as evidências privadas e campos operacionais exigidos sejam anexados. Faltam responsável nominal de cutover, responsável e substituto de rollback, canal/janela/limite decisório, artefatos C3 correlacionados de banco e objetos, cópia offsite verificada, retenção aprovada e compatibilidade/procedimento de migrations.
- Decisão: **NO-GO para cutover**. A autorização condicional Blue-Green permanece válida, mas não satisfaz sozinha os controles ausentes. Não executar restore destrutivo em produção.
