# Backup e Restore

## Diretório oficial

| Contexto | Caminho |
|---|---|
| Host VM | `~/pub-system/backups` |
| Container backend | `/backups` |
| Variável backend | `BACKUP_DIR=/backups` |
| Volume de deploy | `~/pub-system/backups:/backups` |

Não grave backups em `/home/ubuntu/backups`: esse diretório não é montado no backend e não é monitorado pelo Super Admin.

## Backup automático

O script versionado oficial é `scripts/backup.sh`. Ele:

- executa `pg_dump` no container `pub-postgres`, usando as variáveis internas do container;
- grava primeiro em `.tmp`;
- valida tamanho mínimo e gzip;
- move atomicamente para o nome final;
- gera o arquivo `.sha256`;
- não imprime secrets;
- não executa retenção ou exclusão.

O CI executa `bash -n scripts/backup.sh` em runner Ubuntu antes de liberar o deploy Blue-Green.

Cron esperado, a ser aplicado pelo processo operacional aprovado, nunca durante desenvolvimento:

```cron
0 3 * * * /usr/bin/bash /home/ubuntu/pub-system/scripts/backup.sh --daily >> /home/ubuntu/pub-system/logs/backup.log 2>&1
```

Verificação somente leitura:

```bash
crontab -l
ls -lh ~/pub-system/backups/
```

## Backup manual pelo painel

`POST /super-admin/backups/create` usa o módulo existente e grava no mesmo volume oficial. A imagem backend precisa conter `postgresql-client`.

## Scan, validação e retenção

Use o painel `/super-admin/backups`:

1. Execute **Escanear Diretório** para reconciliar arquivos físicos e registros.
2. Valide o arquivo desejado para registrar checksum e integridade.
3. Em **Retenção**, gere o preview.
4. Revise candidatos, bloqueados, protegidos e espaço liberável.
5. Execute somente após confirmação do preview.

Não use `find -delete`, `rm -rf` ou cron de retenção. O backend preserva o último backup válido, bloqueia protegidos, restore em andamento, symlinks e caminhos fora do diretório canônico.

## Restore test

O restore test deve ser executado pelo botão do painel, que usa a implementação isolada existente e registra eventos/auditoria. Restore direto no banco de produção não faz parte deste runbook.

## Evidência sintética PostgreSQL 17

O workflow `.github/workflows/tenant-recovery-pg17-disposable.yml` usa PostgreSQL 17 descartável e `pg_dump`/`pg_restore` reais em dados sintéticos. A candidata de verificação global compara hashes e contagens de linhas de todas as tabelas públicas e o estado das sequences entre o checkpoint do backup e a restauração; também repete o restore no mesmo banco de teste para verificar replay, verifica restrições FK e exercita arquivos ausentes, corrompidos e truncados. O workflow publica métricas sanitizadas com a idade do checkpoint sintético (RPO sintético) e a duração de cada restauração (RTO sintético).

Esses números descrevem somente o runner e o fixture descartável. Não são SLOs operacionais e não provam recuperação de objetos externos, chaves, retenção offsite, cutover ou rollback de produção. O fixture usa o schema de integração do código atual; isso não certifica replay de migrations de produção. Registre PASS somente pelo run verde no SHA exato; a execução real continua separada e exige processo e aprovação próprios.

## Rollout

1. CI completo verde.
2. Merge.
3. Deploy Blue-Green oficial.
4. Validar `/health`.
5. Confirmar o volume `~/pub-system/backups:/backups`.
6. Abrir `/super-admin/backups` e executar scan.
7. Confirmar que o backup diário aparece como automático.
8. Validar o backup e executar preview de retenção sem excluir.
9. Conferir auditoria, incidentes e notificações.
10. Executar restore test quando o ambiente isolado estiver configurado.
