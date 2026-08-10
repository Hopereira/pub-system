# Deploy Boundary — Backend Oracle

Fato consolidado em 2026-08-10.

## Estado confirmado

O deploy backend/Oracle production nao deve ser tratado como consequencia automatica de merge ou push em `main`.

Modelo atual confirmado em `origin/main:.github/workflows/ci.yml`:

```text
push main
→ CI/checks automaticos
→ deploy backend Blue-Green SKIPPED

pull_request main
→ CI/checks automaticos
→ deploy backend Blue-Green SKIPPED

workflow_dispatch default ci-only
→ CI/checks
→ deploy backend Blue-Green SKIPPED

workflow_dispatch + deploy_strategy=blue-green
→ caminho autorizado para deploy backend/Oracle production
```

Legacy candidate permanece manual-only:

```text
workflow_dispatch
+ deploy_strategy=legacy-candidate
+ confirm_legacy=LEGACY
```

## Consequencia

`CI verde` nao significa `deploy executado`.

`merge em main` nao significa `deploy backend autorizado`.

Frontend/Vercel pode ter automacao propria separada em push main; isso nao autoriza SSH, Docker, migration ou backend Oracle.

## Fontes

- `origin/main:.github/workflows/ci.yml`
- `origin/main:docs/deploy/production-deploy.md`
- `docs/deploy/reports/2026-08-10-blue-green-governance-and-deploy.md`
