# Auditoria do Módulo de Backups do Super Admin

Data: 2026-06-14

## Código versus necessidade

| Necessidade | Já existia? | Arquivo atual | Ação |
|---|---|---|---|
| Registros e eventos de backup | Sim | `backend/src/modulos/backup-monitor/entities` | Evoluir entidades existentes |
| Scan de `/backups` | Parcial | `backup-monitor.service.ts` | Reconciliar arquivos, registros ausentes, checksum e origem |
| Status, validação e restore test | Sim | `backup-monitor.controller.ts`, `backup-restore-test.service.ts` | Reaproveitar |
| Caminho sem vazamento e proteção canônica | Não | `backup-monitor.service.ts` | Validar basename, `realpath`, arquivo regular e bloquear symlink |
| Preview de retenção | Não | módulo existente | Criar endpoint e DTO dentro do módulo |
| Exclusão individual e limpeza | Não | módulo existente | Criar endpoints seguros dentro do módulo |
| Auditoria de scan/exclusão/cleanup | Parcial | módulo de audit | Adicionar ações por migration aditiva |
| Incidente em scan crítico | Parcial | integração de incidents existente | Reaproveitar `autoCreateOrUpdate` |
| Notificação operacional | Sim, pelo job | `backup-check.job.ts` | Reaproveitar fluxo existente, sem módulo paralelo |
| Tela Super Admin | Sim | `frontend/src/app/(protected)/super-admin/backups/page.tsx` | Evoluir tela existente |
| Backup automático no diretório oficial | Não | `scripts/backup.sh` | Evoluir script oficial; documentar cron |

## Segurança implementada

- Exclusão recebe somente o ID do registro, nunca caminho arbitrário.
- O nome precisa ser basename válido e extensão permitida.
- Diretório e arquivo são resolvidos por `realpath`.
- Symlinks e arquivos não regulares são bloqueados.
- O caminho canônico precisa permanecer dentro de `BACKUP_DIR`.
- O último backup válido, protegidos e restore em andamento não podem ser excluídos.
- Cleanup preserva `keepLast`, aplica idade e limite máximo.
- Execução recalcula o preview no servidor.
- Inclusão de critical/invalid exige confirmação extra.
- Toda ação exige JWT e `SUPER_ADMIN`.
- Exclusão e cleanup registram motivo, ator, IP/requestId quando disponíveis e resultado.

## Decisões factuais

- `GET /super-admin/backups/scan` não foi criado porque scan grava reconciliação e eventos. O endpoint existente `POST /super-admin/backups/scan` foi mantido.
- `BackupMonitorController` usa `@Controller()` sem prefixo e não existe `setGlobalPrefix` no bootstrap. Portanto a rota efetiva declarada é `GET /super-admin/backups/:id`.
- O candidato Blue-Green executa `node dist/src/run-migrations.js` antes de iniciar `main.js`. A migration é aplicada pelo startup do candidato, antes do switch de Nginx, usando o banco compartilhado. Por isso migrations de rollout Blue-Green devem permanecer retrocompatíveis e aditivas.
- Download não foi implementado: não havia suporte seguro existente e expor arquivo exige contrato específico de autorização, streaming e auditoria.
- O cron não foi aplicado na VM. O repositório contém o script e o cron esperado para rollout aprovado.

## Gates pré-deploy verificados

| Gate | Evidência | Resultado |
|---|---|---|
| Sintaxe Linux do backup | `wsl.exe bash -lc "bash -n scripts/backup.sh"` | Passou após normalização LF |
| Prevenção de CRLF futura | `.gitattributes`: `*.sh text eol=lf` | Implementado |
| Gate Linux no CI | job backend Ubuntu executa `bash -n ../scripts/backup.sh` | Implementado antes do Blue-Green |
| Rota de detalhes | `@Controller()` sem prefixo e ausência de `setGlobalPrefix` | `GET /super-admin/backups/:id` |
| Migration nova | `1751300000000-EnhanceBackupLifecycleAndAudit.ts` | Aditiva, única e pendente do deploy oficial |
| Execução da migration | `backend/Dockerfile.micro`: migration antes de `main.js` | Candidato executa antes do health e do switch |

O startup do candidato roda migrations no banco compartilhado enquanto a cor anterior ainda atende tráfego.
Consequentemente, rollback do código não desfaz migrations, e toda migration deste fluxo precisa ser
retrocompatível com a versão anterior. A migration de backups adiciona colunas e valores de enum, sem
renomear/remover estruturas usadas pela versão ativa.
