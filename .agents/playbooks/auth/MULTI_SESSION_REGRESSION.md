# Certificacao — Auth Multi-Sessao

## Objetivo

Provar que sessoes diferentes em abas diferentes permanecem isoladas e que cookie compartilhado nao troca identidade entre abas.

## Escopo

Frontend auth, BFF auth routes, interceptor API, Bearer token, refresh token, reload e logout.

## Pre-requisitos

- Ambiente seguro.
- Credenciais de teste para pelo menos dois usuarios/personas.
- BrowserContext compartilhado.

## Fontes obrigatorias

- `.agents/core/Agents.md`
- `.agents/core/CHECKLIST_FRONTEND.md`
- `.agents/core/CHECKLIST_BACKEND.md`
- `frontend/src/context/AuthContext.tsx`
- `frontend/src/services/api.ts`

## Ferramentas recomendadas

- Playwright.
- Serena para localizar uso de `sessionStorage`, `Authorization` e refresh.

## Comandos permitidos

- Testes Playwright locais/teste.
- Inspecao de requests sem imprimir tokens.

## Comandos proibidos

- Imprimir token completo.
- Usar credenciais reais em logs.
- Alterar auth para facilitar teste.

## Cenario base futuro

```text
BrowserContext compartilhado

Page A
ADMIN
access_token A

Page B
COZINHA
access_token B

reload A
reload B

request A → Bearer A
request B → Bearer B

cookie compartilhado não troca identidade entre abas
token expirado não assume identidade de outra aba
```

## Evidencias necessarias

- Requests com headers sanitizados.
- Usuario exibido por aba.
- Resultado apos reload.
- Comportamento de token expirado.

## Criterios PASS

- Cada aba preserva seu `sessionStorage['access_token']`.
- `Authorization: Bearer` corresponde a identidade da aba.
- Aba vazia nao restaura outra identidade por refresh cookie compartilhado.

## Criterios FAIL

- Uma aba assume identidade da outra.
- Refresh cookie compartilhado reautentica aba vazia automaticamente.

## Criterios NAO COMPROVADO

- Credenciais ou ambiente indisponiveis.

## Riscos

P0 de acesso indevido por multi-sessao.

## Rollback quando aplicavel

Nao aplicavel a auditoria; correcoes em tarefa separada.

## Relatorio esperado

Trace por aba, headers sanitizados, resultado e status.
