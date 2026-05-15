# Teste Controlado do Sentry Frontend

## Objetivo

Validar que `@sentry/nextjs` está corretamente integrado e que eventos chegam no projeto
`javascript-nextjs` do Sentry, sem afetar usuários reais nem dados de produção.

---

## Rota de teste

```
/super-admin/sentry-test
```

Arquivo: `frontend/src/app/(protected)/super-admin/sentry-test/page.tsx`

---

## Quem pode acessar

Apenas usuários com `cargo === 'SUPER_ADMIN'`. Qualquer outro cargo é redirecionado para
`/dashboard` automaticamente.

---

## Como disparar erro

A página oferece dois métodos de teste, ambos acionados **exclusivamente por botão** —
nenhum erro é disparado automaticamente ao carregar a página.

### Método 1 — Uncaught exception
Clique em **"Disparar erro não tratado"**.

Executa:
```ts
setTimeout(() => {
  throw new Error('Teste Sentry frontend Pub System — uncaught');
}, 0);
```
O `setTimeout` garante que o erro seja capturado pelo handler global do Sentry (não pelo
React error boundary), simulando um erro real de runtime.

### Método 2 — Captura manual
Clique em **"Capturar manualmente (captureException)"**.

Executa:
```ts
Sentry.captureException(new Error('Teste Sentry frontend Pub System — manual'));
```
Envia o evento diretamente ao Sentry sem lançar exceção visível na UI.

---

## Como verificar no Sentry

1. Acesse `sentry.io → codechips → javascript-nextjs → Issues`
2. Filtre por: `Teste Sentry frontend Pub System`
3. Se o evento aparecer em até 30s, a integração está validada ✅
4. Se não aparecer, verifique se `NEXT_PUBLIC_SENTRY_DSN` está configurado na Vercel

---

## Como remover a rota depois

Após a validação, basta deletar a pasta:

```bash
rm -rf frontend/src/app/(protected)/super-admin/sentry-test/
```

Não há referências externas (sem link no sidebar, sem import em outros arquivos).
A rota some automaticamente do build Next.js.

---

## Segurança

| Item | Status |
|---|---|
| Erro só disparado por botão | ✅ |
| Acesso restrito a SUPER_ADMIN | ✅ |
| DSN completo não exibido | ✅ |
| JWT / tokens não exibidos | ✅ |
| Cookies não exibidos | ✅ |
| localStorage / sessionStorage não exibidos | ✅ |
| sendDefaultPii=false preservado | ✅ |
| Session Replay não ativado | ✅ |
| Tracing não ativado | ✅ |

---

## Validações executadas

| Comando | Status |
|---|---|
| `frontend npx tsc --noEmit` | ✅ PASS — 0 erros |
| `frontend npm run build` | ✅ PASS — `/super-admin/sentry-test` compilou |
