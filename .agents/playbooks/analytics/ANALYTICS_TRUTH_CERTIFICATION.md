# Certificacao — Verdade de Analytics

## Objetivo

Provar que dashboards e relatorios exibem dados corretos, tenant-safe e auditaveis. Numero na tela nao prova verdade.

## Escopo

Fonte do dado, query, filtros, tenant, periodo, agregacao, parametros, aproximacoes, hardcodes, amostragem, paginacao, endpoints parciais, garcons, medalhas/ranking e metricas financeiras.

## Pre-requisitos

- Dataset de teste conhecido.
- Tenant isolado.
- Periodo controlado.

## Fontes obrigatorias

- `.agents/core/CHECKLIST_BACKEND.md`
- `.agents/core/CHECKLIST_FRONTEND.md`
- `docs/current/CAPABILITIES.md`
- Codigo de analytics, medalha, caixa e frontend correspondente.

## Ferramentas recomendadas

- Serena/Graphify para tela → hook/service → endpoint → service → query.
- Integration tests para agregacoes.
- Playwright para validar exibicao.

## Comandos permitidos

- Consultas read-only em banco de teste.
- Testes determinísticos com fixtures.

## Comandos proibidos

- Usar dados aproximados como total definitivo.
- Ocultar TODO/hardcode.
- Ajustar dashboard sem validar fonte.

## Evidencias necessarias

- Fixture conhecida.
- Query/endpoint.
- Resultado esperado calculado independentemente.
- Resultado exibido.
- Prova de tenant e periodo.

## Criterios PASS

- Dados exibidos batem com fonte e regras.
- Limitações sao comunicadas quando existirem.

## Criterios FAIL

- Hardcode apresentado como dado real.
- Agregacao errada.
- Vazamento cross-tenant.

## Criterios NAO COMPROVADO

- Sem fixture ou sem teste reprodutivel.

## Riscos

Decisao gerencial ou financeira baseada em numero falso.

## Rollback quando aplicavel

Nao aplicavel a auditoria; correcoes em tarefa separada.

## Relatorio esperado

Tabela por métrica com fonte, calculo, evidencia e veredito.
