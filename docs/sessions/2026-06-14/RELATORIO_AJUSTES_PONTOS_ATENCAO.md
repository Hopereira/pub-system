# Relatório — Ajustes dos Pontos de Atenção

**Data:** 2026-06-14  
**Escopo:** documentação e proteção local de migrations  
**Produção:** sistema já está no ar; nenhum deploy ou acesso de escrita à produção foi realizado

## Objetivo

Corrigir divergências identificadas entre o código atual e a documentação sem alterar
migrations potencialmente aplicadas, infraestrutura ou comportamento do sistema em produção.

## Diagnóstico

- O diretório oficial contém 39 migrations, enquanto documentos ativos informavam 38.
- `AlterIncidentSourceIdToVarchar` e `AddFinancialAnalyticsIndexes` compartilham o timestamp
  `1751200000000`.
- Renomear classe ou timestamp poderia fazer o TypeORM tratar uma migration aplicada como nova.
- O analytics financeiro e as correções de caixa de 11 e 12 de junho não possuíam relatório
  de sessão posterior ao relatório de upload de 7/8 de junho.

## Decisão Segura Para Produção

- Não alterar nome, classe, timestamp ou conteúdo das duas migrations.
- Registrar o par como exceção histórica congelada.
- Fazer `npm run migration:check` aceitar somente esse par e bloquear futuras duplicatas.
- Executar o check de migrations como gate bloqueante no job backend do CI.
- Atualizar documentos ativos para 39 migrations.
- Corrigir documentos arquiteturais antigos que diziam não existir Redis em produção:
  `pub-redis` foi validado operacionalmente em 2026-05-24, mas não está declarado
  no compose oficial e deve continuar sendo verificado na VM.
- Manter pendente apenas a confirmação somente leitura da tabela `migrations` em produção.

## Mudanças Recentes Documentadas

Entre 2026-06-11 e 2026-06-12 foram adicionados dashboard e relatórios V2 com analytics
financeiro, auditoria de vendas, índices financeiros e correções do endpoint
`GET /caixa/analytics/resumo`.

Commits relevantes:

- `46b53e0b` — auditoria de caixa e ordem segura no fechamento de comanda
- `7985019f` — dashboard e relatórios V2 com analytics financeiro
- `2f4f9d3c`, `f5ab371e`, `ac930e91` — correções da migration de índices
- `33e719f6`, `9ce5c7ec` — correções de rota e erro 500 no analytics

## Arquivos Alterados Nesta Sessão

- `backend/scripts/check-migrations-consistency.ts`
- `.github/workflows/ci.yml`
- `docs/database/migration-registry.md`
- `docs/architecture/MASTER_ARCHITECTURE.md`
- `docs/architecture/current-system.md`
- `docs/architecture/infrastructure.md`
- `docs/README.md`
- `docs/IDE_MASTER_PROMPT.md`
- `docs/sessions/2026-06-14/RELATORIO_AJUSTES_PONTOS_ATENCAO.md`
- `frontend/e2e/specs/critical-authenticated.spec.ts`

## Estado de Produção

Consulta somente leitura na VM confirmou:

- cor ativa: `blue`;
- backend ativo: `pub-backend-blue`, saudável;
- commit ativo: `9ce5c7ec9e474c8c839aeea33822c52c0749419a`;
- `https://api.pubsystem.com.br/health`: `status: ok`, banco `up`.

Nenhuma intervenção foi feita na VM, banco, CI/CD ou Vercel.

## Verificação de Migrations em Produção

Consulta executada por SSH em modo somente leitura no container saudável `pub-postgres`
(`postgres:17-alpine`). Nenhum comando de escrita foi executado.

| Verificação | Resultado |
|---|---|
| Total na tabela `migrations` | 39 |
| Total no repositório oficial | 39 |
| Duplicatas encontradas | Somente timestamp `1751200000000`, com 2 registros |
| Par histórico presente | `AddFinancialAnalyticsIndexes1751200000000` e `AlterIncidentSourceIdToVarchar1751200000000` |
| Divergências | Nenhuma |
| Conclusão | Produção e repositório estão sincronizados; não alterar ou reaplicar migrations |

## Jest Open Handles

Comando executado:

```bash
npx jest --runInBand --detectOpenHandles
```

Resultado: 69 suítes e 1192 testes passaram. O Jest não reportou nenhum handle aberto e
não exibiu o aviso de worker encerrado à força. O aviso observado no modo paralelo é
intermitente e não há recurso identificável que justifique uma correção especulativa.

## Validações Locais

- `npm run migration:check` — passou; 39 arquivos, 1 exceção congelada, 0 duplicatas bloqueantes.
- `npm run tenant:unsafe-check` — passou; nenhum uso inseguro fora da allowlist.
- backend `npm run build` — passou.
- frontend `npx tsc --noEmit --incremental false` — passou após escapar o caractere `+`
  em um regex do teste E2E autenticado.
- frontend `npm run build` — passou.
- `git diff --check` — passou.
- `npm test` — passou: 69 suítes, 1192 testes, 0 falhas.

## Risco Residual

O modo paralelo já apresentou aviso intermitente de worker sem teardown, mas a execução
diagnóstica serial com `--detectOpenHandles` não encontrou handle aberto.

O build do frontend permanece com avisos não bloqueantes sobre instrumentação de navegação
do Sentry e múltiplos lockfiles.

Não foi necessário deploy Blue-Green: produção já executa o commit mais recente de runtime,
e as mudanças pendentes são documentação, proteção de migrations, gate de CI e correção de
regex em teste E2E, sem alteração de runtime da aplicação.
