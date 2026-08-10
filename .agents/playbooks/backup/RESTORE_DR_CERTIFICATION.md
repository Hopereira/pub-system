# Certificacao — Restore e Disaster Recovery

## Objetivo

Provar que backup pode ser restaurado com integridade. Backup existe nao significa restore certificado.

## Escopo

Backup, checksum, artefato, restore em PostgreSQL efemero/local, schema, dados, FKs, tenant e fingerprints.

## Pre-requisitos

- Ambiente local/teste seguro.
- PostgreSQL efemero.
- Artefato de backup autorizado.
- Nunca restaurar sobre producao.

## Fontes obrigatorias

- `.agents/core/CHECKLIST_DEPLOY.md`
- `docs/infra/backup-e-restore.md`, se existir.
- `docs/deploy/production-deploy.md`
- Codigo atual de `scripts/backup.sh` e scripts de restore.

## Ferramentas recomendadas

- Git.
- PostgreSQL local/efemero.
- `pg_restore`, `psql`, `pg_dump`.
- Serena/Graphify para mapear backup-monitor.

## Comandos permitidos

- Criar cluster PostgreSQL efemero.
- Restaurar somente em banco descartavel.
- Consultas read-only no banco restaurado.

## Comandos proibidos

- Restore em producao.
- Alterar banco de producao.
- Apagar volumes.
- Executar hard delete.

## Evidencias necessarias

```text
backup
→ checksum
→ artefato
→ PostgreSQL efemero
→ restore
→ schema
→ dados
→ FK
→ tenant
→ contagens
→ fingerprint
→ cleanup
```

## Criterios PASS

- Restore completo em ambiente descartavel.
- Checksums e fingerprints conferem.
- Tabelas criticas e FKs validam.
- Cleanup do ambiente efemero concluido.

## Criterios FAIL

- Restore falha.
- Checksum diverge.
- Schema/dados/FK inconsistentes.

## Criterios NAO COMPROVADO

- Backup indisponivel.
- Ambiente efemero nao disponivel.

## Riscos

Perda de capacidade de recuperacao de desastre.

## Rollback quando aplicavel

Nao aplicavel a ambiente efemero. Em producao, rollback/restore exige autorizacao propria.

## Relatorio esperado

Artefato, checksum, ambiente, comandos, resultados, evidencias e status DR.
