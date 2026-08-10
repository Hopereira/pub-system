# Certificacao — Baseline Limpo de Origin/Main

## Objetivo

Estabelecer qual versao do PubSystem sera auditada, evitando analisar worktree local divergente como se fosse `main` ou producao.

## Escopo

Git, branch, SHA, remote, worktree, arquivos modificados, arquivos nao rastreados, tags e relacao com `origin/main`.

## Pre-requisitos

- Acesso read-only ao repositorio local.
- `git fetch origin` autorizado quando a tarefa exigir estado remoto atual.
- Nao usar `reset --hard`, `git clean`, stash ou checkout destrutivo.

## Fontes obrigatorias

- `docs/current/STATUS_PROJETO.md`
- `.agents/README.md`
- `.agents/core/PROTOCOLO_FERRAMENTAS.md`
- `git status`
- `origin/main`

## Ferramentas recomendadas

- Codex para coordenacao.
- Git para baseline.
- Codebase Memory, Graphify e Serena somente depois do baseline.

## Comandos permitidos

```bash
git status --short --branch
git branch --show-current
git rev-parse HEAD
git rev-parse origin/main
git log -1 --oneline HEAD
git log -1 --oneline origin/main
git remote -v
git diff --name-status
git ls-files --others --exclude-standard
```

## Comandos proibidos

```bash
git reset --hard
git clean
git checkout -- .
git stash
git merge
git rebase
git push
```

## Evidencias necessarias

- Branch local.
- SHA local.
- SHA de `origin/main`.
- Status do worktree.
- Lista de arquivos modificados e untracked relevantes.
- Classificacao `BASELINE_DOCUMENTAL`, `BASELINE_LOCAL`, `BASELINE_ORIGIN_MAIN`.

## Criterios PASS

- Baseline registrado.
- Divergencias explicitadas.
- Auditoria aponta claramente qual SHA esta sendo avaliado.

## Criterios FAIL

- Worktree divergente tratado como `main`.
- Arquivos locais sujos ignorados.
- Mutacao Git destrutiva executada.

## Criterios NAO COMPROVADO

- `origin/main` nao acessivel.
- Estado remoto nao verificavel.

## Riscos

Auditar versao errada e produzir conclusao falsa.

## Rollback quando aplicavel

Nao aplicavel; este playbook e read-only.

## Relatorio esperado

Tabela com branch, HEAD, `origin/main`, worktree, divergencias e decisao sobre o baseline auditado.
