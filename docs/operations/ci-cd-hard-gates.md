# CI/CD Hard Gates

**Última atualização:** 2026-05-24  
**Fase:** C — CI/CD Hard Gates  
**Referência:** `.github/workflows/ci.yml`

---

## Objetivo

Impedir que código com falhas críticas chegue a produção.  
Um "gate" é um job que deve passar para que o deploy ocorra.

---

## Gates bloqueantes

Todos os jobs abaixo **bloqueiam o deploy** se falharem. `continue-on-error` e `|| true` foram
removidos destes checks.

| Job | Check | Falha impede deploy? |
|-----|-------|---------------------|
| `backend` | `npx tsc --noEmit` (type check) | ✅ Sim |
| `backend` | `npm run build` | ✅ Sim |
| `backend` | `npm test` (unit + E2E) | ✅ Sim |
| `tenant-isolation` | Testes de isolamento multi-tenant + RLS unit | ✅ Sim |
| `frontend` | `npm run build` | ✅ Sim |
| `e2e-public-smoke` | Smoke tests públicos (sem credenciais) | ✅ Sim |
| `security` | `npm audit --audit-level=critical` (backend + frontend) | ✅ Sim |

O job `deploy-staging` usa `needs: [backend, frontend, security, tenant-isolation, e2e-public-smoke]`
— deploy só ocorre se **todos** os gates passarem.

---

## Gates informativos (continue-on-error intencional)

| Job | Step | Por que informativo | Quando virar bloqueante |
|-----|------|--------------------|-----------------------|
| `tenant-isolation` | Preparar banco para E2E | Rebuild pode falhar por timing de serviço | Quando E2E de isolamento for estabilizado |
| `tenant-isolation` | `rls:readiness check` | Informativo de estado | Quando RLS for ativado em produção |
| `tenant-isolation` | Auth + permissions E2E | Requer credenciais/seed complexo | Quando seed isolado de CI for criado |
| `deploy-staging` | Post-deploy smoke test | Diagnóstico pós-deploy, não bloqueia rollback | Quando smoke test for integrado ao health check |

---

## npm audit

**Status:** ✅ **Bloqueante desde 2026-05-24**

Resultado confirmado localmente antes de tornar bloqueante:

```
backend:  npm audit --audit-level=critical  → 0 vulnerabilities
frontend: npm audit --audit-level=critical  → 0 vulnerabilities
```

**Política:**
- `npm audit --audit-level=critical` falha o CI se qualquer vulnerabilidade crítica for encontrada.
- Se uma dependência introduzir nova vulnerabilidade crítica:
  1. Avaliar se é exploitável no contexto do projeto.
  2. Atualizar/remover o pacote afetado.
  3. Se não houver fix disponível, documentar em `docs/security/npm-audit-hardening-plan.md` com prazo.
  4. Não usar `|| true` sem entrada de risco documentada.

---

## --legacy-peer-deps

**Status:** ✅ **Removido desde 2026-05-24**

Diagnóstico feito na Fase C:
- `npm install --package-lock-only` passa sem `--legacy-peer-deps` em backend e frontend.
- A flag era resíduo histórico do conflito NestJS v10→v11 + Swagger (resolvido em fases anteriores).
- Frontend tem apenas `EBADENGINE` warning (Node 20.17 vs requisito 20.19+) — não é conflito de peer deps.

Removido de:
- `.github/workflows/ci.yml` (todos os jobs)
- `backend/Dockerfile`
- `backend/Dockerfile.micro`
- `backend/Dockerfile.prod`

---

## Public smoke test

**Status:** ✅ **Bloqueante em main desde 2026-05-24**

- Sem credenciais — testa apenas rotas públicas.
- Roda após o job `frontend` (needs: [frontend]).
- Resultado bloqueia `deploy-staging`.
- Report Playwright sempre publicado como artifact (mesmo em falha).

---

## Fluxo completo do pipeline

```
push main
  ├── backend (tsc + build + unit + E2E)
  ├── frontend (build)
  │     └── e2e-public-smoke (smoke tests bloqueantes)
  ├── tenant-isolation (needs: backend)
  └── security (audit crítico — needs: backend + frontend)
          └── deploy-staging (needs: todos acima)
                ├── Build Docker image (runner CI)
                ├── Deploy to Oracle VM
                ├── Health check (bloqueante)
                └── Post-deploy smoke (informativo)
```

---

## Adicionar um novo gate

1. Criar o job no `.github/workflows/ci.yml`.
2. Adicionar o job em `needs:` do `deploy-staging`.
3. **Nunca** usar `continue-on-error: true` em novo gate crítico.
4. Documentar aqui com justificativa.

---

## Referências

- `docs/operations/production-hardening-checklist.md`
- `docs/security/repository-hygiene-and-debug-removal.md`
- `docs/security/public-comanda-websocket-security.md`
- `.github/workflows/ci.yml`
