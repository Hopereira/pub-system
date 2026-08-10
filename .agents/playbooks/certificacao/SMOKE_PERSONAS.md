# Certificacao — Smoke por Persona

## Objetivo

Provar jornadas reais por persona. Tela carregada nao prova jornada funcional.

## Escopo

Personas:

```text
SUPER_ADMIN
ADMIN
GERENTE
GARCOM
COZINHA
BARTENDER
CAIXA
CLIENTE
```

## Pre-requisitos

- Ambiente alvo definido.
- Credenciais fornecidas por canal seguro, nunca inventadas.
- Autorizacao explicita para qualquer teste em producao.

## Fontes obrigatorias

- `docs/current/PERMISSOES.md`
- `docs/current/CAPABILITIES.md`
- `.agents/core/CHECKLIST_FRONTEND.md`
- `.agents/core/CHECKLIST_BACKEND.md`
- `.agents/core/PROTOCOLO_FERRAMENTAS.md`

## Ferramentas recomendadas

- Playwright para jornadas.
- Serena/Graphify para mapear tela → service → endpoint.
- OmniParser para inspeção visual quando houver UI.

## Comandos permitidos

- Testes Playwright locais ou contra ambiente autorizado.
- Consultas read-only de configuracao.

## Comandos proibidos

- Criar dados irreversiveis em producao sem autorizacao.
- Usar credenciais inventadas.
- Executar hard delete, deploy, migrations ou backup/restore.

## Matriz

| Persona | Jornada | Role | Feature | Backend | Frontend | Playwright | Producao |
|---|---|---|---|---|---|---|---|
| SUPER_ADMIN | A definir | SUPER_ADMIN | Global | A provar | A provar | A provar | A provar |
| ADMIN | A definir | ADMIN | A definir | A provar | A provar | A provar | A provar |
| GERENTE | A definir | GERENTE | A definir | A provar | A provar | A provar | A provar |
| GARCOM | A definir | GARCOM | A definir | A provar | A provar | A provar | A provar |
| COZINHA | A definir | COZINHEIRO | A definir | A provar | A provar | A provar | A provar |
| BARTENDER | A definir | BARTENDER | A definir | A provar | A provar | A provar | A provar |
| CAIXA | A definir | CAIXA | A definir | A provar | A provar | A provar | A provar |
| CLIENTE | A definir | Publica/cliente | A definir | A provar | A provar | A provar | A provar |

## Evidencias necessarias

- Screenshot ou trace quando permitido.
- Requests/responses sem segredo.
- Resultado esperado e obtido.
- Prova de permissao, FeatureGate e tenant.

## Criterios PASS

- Jornada executada com acao real e resultado correto.
- Sem vazamento cross-tenant.
- Loading, erro e empty state avaliados quando aplicavel.

## Criterios FAIL

- Persona acessa dado/acao indevida.
- UI mostra capability inexistente.
- Backend rejeita caminho que a UI promete como disponivel.

## Criterios NAO COMPROVADO

- Credencial ausente.
- Ambiente nao autorizado.
- Dependencia externa indisponivel.

## Riscos

Falso positivo de tela carregada.

## Rollback quando aplicavel

Para testes que criam dados, definir cleanup seguro antes de executar.

## Relatorio esperado

Matriz por persona com evidencias e status padronizado.
