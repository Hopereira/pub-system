# Certificacao — LGPD Operacional

## Objetivo

Diferenciar paginas legais de LGPD operacional implementada e comprovada.

## Escopo

Consentimento, versao de termos, aceite, reaceite, timestamp, usuario, tenant, cookies, persistencia, auditoria, revogacao, exportacao, anonimização/exclusao e rollout.

## Pre-requisitos

- Ambiente seguro.
- Usuario/tenant de teste.
- Politica de dados definida.
- Nenhuma exclusao real sem autorizacao especifica.

## Fontes obrigatorias

- `docs/legal/*`
- `docs/current/SEGURANCA.md`
- `.agents/core/CHECKLIST_BACKEND.md`
- `.agents/core/CHECKLIST_FRONTEND.md`
- Modulo `legal`.

## Ferramentas recomendadas

- Serena para services/controllers/entities.
- Playwright para aceite/reaceite/cookies.
- Integration tests para persistencia/auditoria.

## Comandos permitidos

- Testes em dados de teste.
- Consultas read-only.

## Comandos proibidos

- Excluir/anonymizar dados reais.
- Alterar termos em producao sem governanca.
- Imprimir dados pessoais sensiveis.

## Evidencias necessarias

- Registro de aceite com versao.
- Reaceite quando versao muda.
- Preferencias de cookies persistidas.
- Privacy request criada e processada conforme escopo.
- Auditoria.

## Criterios PASS

- Fluxo operacional completo comprovado em ambiente seguro.

## Criterios FAIL

- Aceite nao persiste.
- Versao nao e rastreada.
- Pedido LGPD nao tem trilha/auditoria.

## Criterios NAO COMPROVADO

- Feature flag desligada.
- Processo manual nao documentado.

## Riscos

Risco juridico/compliance e falsa declaracao comercial.

## Rollback quando aplicavel

Reverter somente dados de teste. Alteracoes legais reais exigem tarefa separada.

## Relatorio esperado

Matriz LGPD com evidencias por requisito.
