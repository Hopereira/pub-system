# Relatório — Teste Controlado do Sentry Frontend

**Data:** 2026-05-14
**Branch:** `feat/sentry-nextjs-observability`

---

## 1. Objetivo

Criar rota de teste controlado para validar que `@sentry/nextjs` envia eventos ao projeto
`javascript-nextjs` no Sentry, sem afetar usuários reais.

---

## 2. Arquivos criados

| Arquivo | Descrição |
|---|---|
| `frontend/src/app/(protected)/super-admin/sentry-test/page.tsx` | Página de teste |
| `docs/observability/sentry-frontend-test.md` | Documentação permanente |
| `docs/observability/reports/2026-05-14-sentry-frontend-test.md` | Este relatório |

---

## 3. Arquivos alterados

Nenhum arquivo existente foi alterado.

---

## 4. Rota criada

| Item | Detalhe |
|---|---|
| Rota | `/super-admin/sentry-test` |
| Acesso | `SUPER_ADMIN` apenas |
| Erro automático no load | ❌ Não |
| Erro por botão | ✅ Sim |
| Métodos disponíveis | uncaught via `setTimeout` + `captureException` manual |

---

## 5. Segurança

| Item | Status |
|---|---|
| Erro só disparado por botão | ✅ |
| Acesso restrito a SUPER_ADMIN | ✅ |
| DSN completo não exibido | ✅ |
| JWT / tokens não exibidos | ✅ |
| sendDefaultPii=false preservado | ✅ |
| Session Replay não ativado | ✅ |
| Tracing não ativado | ✅ |
| Dados sensíveis enviados ao Sentry | ❌ Nenhum |

---

## 6. Validações executadas

| Comando | Status |
|---|---|
| `frontend npx tsc --noEmit` | ✅ PASS — 0 erros |
| `frontend npm run build` | ✅ PASS — `/super-admin/sentry-test` compilou |

---

## 7. Como validar no Sentry

1. Fazer deploy desta branch para a Vercel (ou mergar para `main`)
2. Acessar `https://pubsystem.com.br/super-admin/sentry-test` com conta SUPER_ADMIN
3. Clicar em **"Disparar erro não tratado"** ou **"Capturar manualmente"**
4. Acessar `sentry.io → codechips → javascript-nextjs → Issues`
5. Filtrar por `Teste Sentry frontend Pub System`
6. Confirmar que o evento aparece em até 30 segundos

---

## 8. Como remover depois

```bash
rm -rf frontend/src/app/(protected)/super-admin/sentry-test/
git add -A
git commit -m "chore: remover rota de teste do Sentry"
git push origin main
```

Nenhuma outra limpeza necessária — a rota não tem links externos nem imports em outros arquivos.
