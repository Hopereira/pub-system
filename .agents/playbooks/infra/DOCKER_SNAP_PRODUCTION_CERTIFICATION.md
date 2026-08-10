# Certificacao — Docker Snap em Producao

## Objetivo

Determinar se o risco de auto-refresh do Docker Snap ainda pode derrubar containers criticos.

## Escopo

Inspecao read-only de runtime Docker, Snap, containers, logs e janela de refresh. Nao corrigir nesta certificacao sem autorizacao separada.

## Pre-requisitos

- Autorizacao explicita para acesso read-only a producao.
- Nenhuma acao de restart, prune, build ou install.

## Fontes obrigatorias

- `.agents/core/CHECKLIST_DEPLOY.md`
- `docs/sessions/2026-07-31/RELATORIO_SESSAO_RECUPERACAO_DOCKER_VM.md`
- `docs/2026-07-31-P0-auditoria-docker-oracle.md`

## Ferramentas recomendadas

- GitHub Actions logs quando disponiveis.
- SSH read-only somente se autorizado.

## Comandos permitidos

```bash
docker ps
docker inspect
docker logs --tail
snap changes
snap change <id>
journalctl -u docker --since
journalctl -u containerd --since
```

## Comandos proibidos

```bash
docker build
npm install
docker system prune --volumes
docker compose down -v
docker restart
snap refresh
```

## Evidencias necessarias

- Instalacao Docker atual.
- Estado de `pub-postgres`, `pub-redis`, backend ativo.
- Restart count.
- Logs recentes.
- Eventos de Snap/containerd.

## Criterios PASS

- Risco mitigado ou controlado com evidencia objetiva.
- Containers criticos healthy e sem restart loop.

## Criterios FAIL

- Docker Snap ainda com auto-refresh sem controle conhecido.
- Containers criticos instaveis.

## Criterios NAO COMPROVADO

- Sem acesso read-only ou logs indisponiveis.

## Riscos

P0 de indisponibilidade por runtime Docker.

## Rollback quando aplicavel

Nao aplicavel em auditoria read-only.

## Relatorio esperado

Status do risco Docker Snap, evidencias, lacunas e recomendacao operacional.
