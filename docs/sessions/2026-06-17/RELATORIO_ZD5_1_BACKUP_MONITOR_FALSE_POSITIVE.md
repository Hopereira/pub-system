# Relatório ZD5.1 — Correção de falso positivo do Backup Monitor

**Data:** 2026-06-17  
**Escopo:** `backup-monitor` e integração de incidente do scan manual  
**Produção:** nenhuma ação executada em produção

## Problema

O scan de backups misturava saúde operacional com consistência histórica do inventário.
Qualquer registro antigo em `backup_records` sem arquivo físico correspondente fazia o scan
retornar `critical`, mesmo quando o backup mais recente era válido, recente e com restore test
aprovado.

Regra anterior:

```ts
status: missing > 0 ? 'critical' : currentStatus.status
```

## Correção

- `backup_missing` continua sendo registrado para cada arquivo histórico ausente.
- `scan_completed` agora fica `warning` quando há inconsistência de inventário, mas a saúde atual
  não está crítica.
- `scanBackupDirectory()` passa a retornar metadata operacional:
  - `reason`
  - `currentHealthStatus`
  - `missingRecords`
  - `latestBackupFileName`
  - `latestBackupStatus`
  - `restoreTestStatus`
- Incidente crítico é mantido apenas para risco real de backup.
- Inconsistência de inventário gera incidente não crítico com título `Inventário de backups inconsistente`.

## Regras Efetivas

| Condição | Resultado |
|---|---|
| Diretório indisponível | `unavailable` / incidente crítico |
| Sem backup disponível | `critical` / incidente crítico |
| Último backup vazio | `critical` / incidente crítico |
| Último backup ilegível | `critical` / incidente crítico |
| Último backup inválido | `critical` / incidente crítico |
| Sem backup recente | `critical` / incidente crítico |
| Restore test falhou | `critical` / incidente crítico |
| Último backup válido, recente, restore aprovado e registros históricos ausentes | `warning` / incidente não crítico |
| Último backup válido, recente, restore aprovado e sem inconsistências | `ok` |

## Arquivos Alterados

| Arquivo | Alteração |
|---|---|
| `backend/src/modulos/backup-monitor/backup-monitor.service.ts` | Separação entre saúde atual e inconsistência de inventário no resultado do scan |
| `backend/src/modulos/backup-monitor/backup-monitor.controller.ts` | Incidente crítico apenas para risco real; inventário inconsistente vira alerta/incidente não crítico |
| `backend/src/modulos/backup-monitor/tests/backup-monitor.spec.ts` | Cobertura dos cenários A, B, C e D |
| `backend/src/modulos/backup-monitor/tests/backup-monitor.controller-contract.spec.ts` | Cobertura da severidade/título dos incidentes do scan |

## Validação

| Comando | Resultado |
|---|---|
| `npm test -- --runInBand backup-monitor.spec.ts backup-monitor.controller-contract.spec.ts` | passou — 47 testes |
| `npm run lint` | passou — 0 erros / warnings legados |
| `npm run build` | passou |
| `npm test` | passou — 71 suítes / 1227 testes |

## Restrições Confirmadas

- Nenhuma migration criada.
- Nenhuma entidade alterada.
- Nenhuma tabela alterada.
- Restore test não foi reestruturado.
- Retenção, scheduler, auth, tenant e entidade `Incident` não foram alterados.
