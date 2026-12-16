# OP41 PROD-04 — candidata local de timestamp de fechamento

## Estado

- Baseline: main `217e7fded81edfd6ba9bd985a479eff6a8b2f0dd`.
- Branch: `op41/prod04-close-timestamp-217e7fd`.
- Implementação local: `Comanda.dataFechamento` nullable; o fechamento grava o instante no mesmo `withTenantTransaction` que registra a venda e persiste `FECHADA`.
- Migration `1797379200000-AddComandaDataFechamento`: aditiva, `ADD COLUMN IF NOT EXISTS`, sem backfill. A coluna fica `NULL` para fechamentos históricos cujo instante não foi registrado.
- Auditoria financeira existente reconhece `dataFechamento`; teste focal cobre ausência do diagnóstico de timestamp quando o campo está preenchido.

## Evidência e limites

- Jest focal: 2 suites, 4 casos passaram — fechamento novo, retry preservando o timestamp e sem nova venda, falha ao registrar venda sem persistir o timestamp, e leitura do campo pela auditoria.
- `tsc --noEmit --pretty false -p tsconfig.build.json` passou sem saída; `git diff --check` passou.
- Foi adicionada a integração `backend/test/integration/comanda-data-fechamento-migration.postgres.spec.ts`, usando `createPostgresIntegrationContext` (rejeita `DATABASE_URL` e bancos/hosts não-test). No fixture PostgreSQL schema-synced, o teste faz DROP temporário, roda a migration no mesmo QueryRunner transacional, verifica coluna nullable e todas as linhas pré-existentes ainda nulas, e sempre faz rollback.
- A integração PostgreSQL não foi executada neste ciclo: nenhum banco/container foi iniciado. Seu escopo é limitado a DDL/teste em transação com rollback garantido.
- A migration não foi executada em PostgreSQL. Nenhuma validação de runtime ou produção foi feita; PROD-04 não está certificado.
- Nenhum dado histórico foi alterado ou inferido a partir de `MovimentacaoCaixa.data/hora`.

## Rollback e risco

- Migration é forward-only; `down()` lança erro deliberadamente porque remover a coluna descartaria evidência de fechamento coletada após a migration.
- O schema é aditivo e nullable, compatível com leituras antigas que ignoram a coluna. Não há deploy ou rollback de aplicação neste candidato.
- Próximo gate: aplicar migration e provar fechamento/retry/auditoria em PostgreSQL isolado antes de qualquer integração certificada.

## Disposição PROD-07

- Nenhuma implementação de bloqueio por `INATIVO`: o código usa esse valor como estado de presença/turno (default e checkout), e o login atual o promove para `ATIVO` após credenciais válidas. Rejeitar o estado no login quebraria o fluxo existente.
- A ocorrência PROD-07 não comprova bypass de conta revogada. A única decisão de negócio em aberto é se o produto exige um sinal separado de revogação de acesso; mantenha-a pendente até esse cenário ser confirmado. Não reutilizar `INATIVO` para esse fim.

## Recuperação seletiva PROD-08..14

- A revisão da matriz existente apontou PROD-09 (P1) como o delta técnico mais concreto: `pedido-analytics.service.ts` tem TODO em `calcularTemposPedidos` e não preenche os tempos do DTO, apesar de `ItemPedido` persistir `iniciadoEm`, `prontoEm`, `entregueEm`, `tempoPreparoMinutos` e campos de entrega; `PedidoTempoDto` já declara os campos de saída.
- Não foi alterado: a regra de agregação por pedido não está definida. Vários itens podem ser preparados em paralelo, então somar tempos, usar média dos itens ou medir do primeiro início à última entrega produz métricas diferentes; a seleção de cancelados/em preparo também não está especificada. Próximo passo é fixar essa definição antes de calcular o resultado.
- PROD-08/10/11/12 têm causa/fonte ainda não correlacionada na matriz; PROD-13 depende de semântica de setor/local; PROD-14 registra desempate pendente de decisão do owner. Nenhuma implementação adicional foi feita.

## Compatibilidade de release — revisão estática

- `backend/Dockerfile.prod` inicia `npm run start:prod`; esse script executa `dist/src/run-migrations.js` antes da aplicação.
- `scripts/deploy-blue-green.sh` sobe o container inativo e só então verifica health/readiness. Em falha técnica o candidato é removido, sem rollback de schema; `scripts/rollback-global.sh` troca para a imagem anterior e declara o banco inalterado.
- Portanto, compatibilidade da migration com a versão anterior precisa ser provada sobre o schema pós-migration. Para este delta, a coluna é aditiva e nullable e o código anterior não a consulta; isso é avaliação estática, não prova de runtime/rollback.
- Nenhum Docker, banco ou serviço foi iniciado nesta revisão. Próximo gate de release: rodar a integração PostgreSQL transacional adicionada e provar imagem nova/antiga contra schema migrado em ambiente isolado; RELEASE permanece NO_GO.
