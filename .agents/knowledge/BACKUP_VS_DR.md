# Backup vs Disaster Recovery

Fato consolidado em 2026-08-10.

## Regra

```text
BACKUP EXISTE
≠
RESTORE CERTIFICADO
```

O C3 backup coverage foi integrado e deployado, mas isso nao certifica recuperacao de desastre.

## Evidencia

Track E publicou coordenacao de backup coverage com snapshot, membership, checksum e binding.

PR #447, relacionado a restore artifact byte identity, foi fechado sem merge.

## Exigencia para certificacao DR

Usar `.agents/playbooks/backup/RESTORE_DR_CERTIFICATION.md`.

Nunca restaurar sobre producao.
