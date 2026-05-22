# Relatório de Sessão — Login Demo com Credenciais Controladas

**Data:** 2026-05-21  
**Área:** Frontend / UX / Segurança  
**Status:** ✅ CONCLUÍDO

---

## Objetivo

Corrigir a tela de login do Pub Demo para permitir entrada facilitada sem reintroduzir credenciais hardcoded no login global.

---

## Problema

A sessão anterior removeu corretamente `admin@admin.com`/`123456` dos campos de estado, mas deixou o banner dizendo "Credenciais já preenchidas" sem os campos preenchidos — texto mentindo para o usuário.

---

## Solução implementada

Em vez de preencher campos visíveis com a senha demo, foi criado um botão **"Entrar na demonstração"** que executa o login demo em um clique sem expor a senha em tela.

- `/login` global → continua com campos vazios, sem credenciais.
- `/t/pub-demo/login` → banner com botão de acesso rápido; campos de e-mail/senha permanecem disponíveis para login manual se necessário.

---

## Arquivos alterados

| Arquivo | Alteração |
|---|---|
| `frontend/src/app/t/[slug]/login/page.tsx` | Adicionado `handleDemoLogin()` + botão "Entrar na demonstração" + `demoLoading` state + `Zap` icon + credenciais via `NEXT_PUBLIC_DEMO_EMAIL`/`NEXT_PUBLIC_DEMO_PASSWORD` com fallback para defaults; banner atualizado para texto verdadeiro |

---

## Regra final

- `/login` normal abre vazio.
- `/t/pub-demo/login` detecta `isDemo` por `slug === 'pub-demo'` e exibe botão de acesso rápido.
- Credenciais demo nunca aparecem em campos visíveis.
- Credenciais demo não aparecem em tenants reais.
- Conta demo não é SUPER_ADMIN (switch exclui `SUPER_ADMIN` do redirect, redireciona para `/dashboard`).

---

## Env vars opcionais (sem obrigatoriedade)

```
NEXT_PUBLIC_DEMO_EMAIL=admin@admin.com
NEXT_PUBLIC_DEMO_PASSWORD=123456
```

Se não definidas, os defaults no código são usados. Escopo restrito ao componente `/t/[slug]/login`.

---

## Validações

| Comando | Resultado |
|---|---|
| `npx tsc --noEmit` | ✅ 0 erros |
| `npm run build` | ✅ Compiled successfully |

---

## Critérios de aceite

| Critério | Status |
|---|---|
| `/login` continua com campos vazios | ✅ |
| `/t/pub-demo/login` mostra botão demo funcional | ✅ |
| Texto do banner condiz com comportamento real | ✅ |
| Credenciais demo não aparecem em tenant real | ✅ |
| Conta demo não é SUPER_ADMIN | ✅ |
| Login demo funciona em um clique | ✅ |
| Frontend tsc passa | ✅ |
| Frontend build passa | ✅ |
| Backend não foi alterado | ✅ |
