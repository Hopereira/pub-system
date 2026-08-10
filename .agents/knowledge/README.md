# Knowledge

Pasta reservada para conhecimento consolidado do PubSystem.

Finalidade:

- Guardar resumos estaveis de decisoes, padroes, dependencias e comportamentos recorrentes.
- Evitar redescoberta de informacoes ja auditadas.
- Apoiar agentes de IA em tarefas futuras sem substituir `docs/current/STATUS_PROJETO.md`.

Nao adicionar conhecimento especulativo. Todo item futuro deve apontar para fonte documental ou codigo verificado.

## Itens consolidados

- `DEPLOY_BOUNDARY.md`: separacao entre CI, merge em main e deploy backend/Oracle manual.
- `AUTH_MULTI_SESSION_ARCHITECTURE.md`: isolamento por aba via `sessionStorage['access_token']` e Bearer.
- `BACKUP_VS_DR.md`: diferenca entre backup coverage e restore/DR certificado.

## Incidente P0 Docker/Oracle — 2026-07-31

Consulta histórica citada: `docs/2026-07-31-P0-auditoria-docker-oracle.md` e `docs/roadmaps/2026-07-31-P0-RECUPERACAO-DOCKER-ORACLE.md`. Se esses documentos não estiverem versionados no baseline auditado, tratar como referência histórica local e não como evidência disponível. O estado atual da VM e dos backups permanece desconhecido; não inferir a causa do HTTP 523 a partir do incidente histórico.
