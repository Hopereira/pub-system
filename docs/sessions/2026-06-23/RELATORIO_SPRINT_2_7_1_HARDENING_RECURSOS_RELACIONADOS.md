# Relatorio Sprint 2.7.1 - Hardening de Recursos Relacionados em Rotas Publicas

Data: 2026-06-23

Classificacao: [SEGURANCA] [MULTI-TENANT] [E2E] [CORRECAO CONTROLADA]

## Objetivo

Corrigir os riscos reais identificados na Sprint 2.7 sem alterar a arquitetura publica:

- R2: `PATCH /comandas/:id/ponto-entrega` aceitava ponto de entrega de outro tenant.
- R6: `PATCH /comandas/:id/local` aceitava mesa ou ponto de entrega de outro tenant.
- R7: `POST /pedidos/cliente` aceitava produto de outro tenant.
- R4: auditar e documentar a decisao sobre mesa e ponto de entrega simultaneos, sem corrigir nesta sprint.

Mantido intacto:

- Capability URL por UUID.
- QR de comanda.
- QR de evento.
- Pagina publica de evento.
- `publicAccessToken` no WebSocket.
- `GET /comandas/:id/public`.
- `GET /eventos/publicos/:id`.
- `GET /paginas-evento/:id/public`.

## Auditoria R2

Fluxo auditado:

```text
PATCH /comandas/:id/ponto-entrega
  -> ComandaController.updatePontoEntrega()
  -> ComandaService.updatePontoEntrega()
  -> comandaRepository.rawRepository.findOne({ where: { id: comandaId } })
  -> pontoEntregaRepository.rawRepository.findOne({ where: { id: dto.pontoEntregaId } })
  -> comandaRepository.rawRepository.save(comanda)
```

Entidades:

- `Comanda` possui `tenantId`.
- `PontoEntrega` possui `tenantId`.

Repository:

- `ComandaRepository`, via `rawRepository`, para manter o modelo capability URL da comanda.
- `PontoEntregaRepository`, via `rawRepository`, pois a rota publica nao deve depender do `BaseTenantRepository`.

Diagnostico:

- A comanda era carregada por UUID sem filtro de tenant. Isto e intencional pelo modelo capability URL.
- O ponto de entrega tambem era carregado por UUID sem filtro de tenant.
- Nao existia validacao `novoPonto.tenantId === comanda.tenantId`.
- O frontend cliente principal usa `PATCH /comandas/:id/local` via `MudarLocalModal`.
- Ha service legado/alternativo em `pontoEntregaService.ts` usando `PATCH /comandas/:id/ponto-entrega`.
- Eventos e paginas de evento nao usam essa rota diretamente.

Correcao:

- Mantida a busca da comanda por UUID.
- Adicionada validacao apos carregar o ponto:

```ts
if (novoPonto.tenantId !== comanda.tenantId) {
  throw new BadRequestException(
    'O ponto de entrega informado não pertence ao mesmo tenant da comanda.',
  );
}
```

Resultado:

- Ponto do mesmo tenant continua funcionando.
- Ponto de outro tenant retorna `400`.
- Capability URL da comanda permanece intacta.

## Auditoria R6

Fluxo auditado:

```text
PATCH /comandas/:id/local
  -> ComandaController.updateLocal()
  -> ComandaService.updateLocal()
  -> comandaRepository.rawRepository.findOne({ where: { id: comandaId } })
  -> se mesaId:
       mesaRepository.rawRepository.findOne({ where: { id: dto.mesaId } })
  -> se pontoEntregaId:
       pontoEntregaRepository.rawRepository.findOne({ where: { id: dto.pontoEntregaId } })
  -> comandaRepository.rawRepository.save(comanda)
```

Entidades:

- `Comanda` possui `tenantId`.
- `Mesa` possui `tenantId`.
- `PontoEntrega` possui `tenantId`.

Diagnostico:

- A comanda era carregada por UUID sem filtro de tenant, preservando o modelo capability URL.
- `mesaId` era resolvido apenas por UUID.
- `pontoEntregaId` era resolvido apenas por UUID.
- Nao existia validacao:

```ts
mesa.tenantId === comanda.tenantId
pontoEntrega.tenantId === comanda.tenantId
```

Correcao:

- Mantida a busca da comanda por UUID.
- Adicionada validacao de tenant para mesa:

```ts
if (mesa.tenantId !== comanda.tenantId) {
  throw new BadRequestException(
    'A mesa informada não pertence ao mesmo tenant da comanda.',
  );
}
```

- Adicionada validacao de tenant para ponto de entrega:

```ts
if (ponto.tenantId !== comanda.tenantId) {
  throw new BadRequestException(
    'O ponto de entrega informado não pertence ao mesmo tenant da comanda.',
  );
}
```

Resultado:

- Mesa do mesmo tenant continua funcionando.
- Ponto do mesmo tenant continua funcionando.
- Mesa de outro tenant retorna `400`.
- Ponto de outro tenant retorna `400`.

## Auditoria R7

Fluxo auditado:

```text
POST /pedidos/cliente
  -> PedidoController.createFromCliente()
  -> PedidoService.createFromCliente()
  -> comandaRepository.rawRepository.findOne({ where: { id: comandaId } })
  -> produtoRepository.rawRepository.find({ where: { id: In(produtoIds) } })
  -> itemPedidoRepository.rawRepository.create(...)
  -> pedidoRepository.rawRepository.save(...)
```

Entidades:

- `Comanda` possui `tenantId`.
- `Produto` possui `tenantId`.
- `Pedido` e `ItemPedido` herdam `tenantId` da comanda.

Diagnostico:

- A comanda era resolvida por UUID, como capability URL.
- Os produtos eram resolvidos somente por UUID.
- A rota usava `rawRepository`, adequado para rota publica, mas faltava filtro explicito por tenant.
- O risco era real: se o cliente soubesse um `produtoId` de outro tenant, o item poderia ser criado dentro de pedido do tenant da comanda, referenciando produto externo.

Correcao:

- Mantida a busca publica da comanda por UUID.
- Alterada a consulta de produtos para exigir o mesmo tenant da comanda:

```ts
const produtos = await this.produtoRepository.rawRepository.find({
  where: { id: In(produtoIds), tenantId: comanda.tenantId } as any,
});
```

Resultado:

- Produto do mesmo tenant continua funcionando.
- Produto de outro tenant passa a ser tratado como nao encontrado (`404`).
- O pedido publico continua herdando `tenantId` da comanda.
- Nao houve alteracao no modelo capability URL.

## Decisao R4

Pergunta:

- A regra oficial e Mesa XOR PontoEntrega?
- Ou Mesa + PontoEntrega simultaneamente?

Evidencias encontradas:

- `ComandaService.create()` possui validacao explicita:

```ts
if (mesaId && pontoEntregaId) {
  throw new BadRequestException(
    'A comanda não pode ter mesa E ponto de entrega ao mesmo tempo.',
  );
}
```

- `ComandaService.updateLocal()` tambem aplica comportamento XOR:
  - Ao definir mesa, limpa `pontoEntrega` e `pontoEntregaId`.
  - Ao definir ponto de entrega, limpa `mesa`.

- `ComandaService.updatePontoEntrega()` nao limpa `mesa`, mantendo a inconsistência historica documentada como R4.

Decisao nesta sprint:

- R4 nao foi corrigido, conforme solicitado.
- A evidencia tecnica aponta para regra Mesa XOR PontoEntrega.
- Como a sprint exigiu apenas documentar R4, a decisao final de produto fica registrada como:

```text
Decisao pendente de produto, com forte evidencia tecnica de que a regra pretendida e Mesa XOR PontoEntrega.
```

## Impacto Arquitetural

Capability URL:

- Sem alteracao.
- UUID continua autorizando acesso ao recurso raiz da URL.
- `GET /comandas/:id/public` nao foi alterado.
- `GET /eventos/publicos/:id` nao foi alterado.
- `GET /paginas-evento/:id/public` nao foi alterado.

`publicAccessToken`:

- Sem alteracao.
- Continua protegendo WebSocket, nao REST.

Fluxos avaliados:

| Fluxo | Pode quebrar? | Justificativa |
|---|---|---|
| Portal cliente | Nao | Continua lendo comanda por UUID e usando `/local` com mesas/pontos listados do mesmo tenant |
| Cardapio QR | Nao | Produto publico do mesmo tenant continua aceito |
| Recuperacao de comanda | Nao | `GET /comandas/recuperar` nao foi alterado |
| Eventos | Nao | `eventoId`, `paginaEventoId` e criacao publica de comanda nao foram alterados |
| Pagina de evento | Nao | `GET /paginas-evento/:id/public` nao foi alterado |
| Garcom | Nao | Rotas autenticadas e pedido operacional continuam passando no E2E |
| Caixa | Nao | Fechamento de comanda e resumo financeiro continuam passando no E2E |
| Cozinha | Nao | Fluxo de preparo/status continua passando no E2E |

## Correcoes Aplicadas

1. `ComandaService.updatePontoEntrega()`
   - Bloqueia ponto de entrega cujo `tenantId` difere do `tenantId` da comanda.

2. `ComandaService.updateLocal()`
   - Bloqueia mesa cujo `tenantId` difere do `tenantId` da comanda.
   - Bloqueia ponto de entrega cujo `tenantId` difere do `tenantId` da comanda.

3. `PedidoService.createFromCliente()`
   - Busca produtos publicos por `id` e `tenantId` da comanda.

## Arquivos Alterados

| Arquivo | Tipo | Mudanca |
|---|---|---|
| `backend/src/modulos/comanda/comanda.service.ts` | Producao | Validacao de tenant para mesa/ponto em mutacoes publicas |
| `backend/src/modulos/pedido/pedido.service.ts` | Producao | Filtro `tenantId: comanda.tenantId` ao carregar produtos no pedido publico |
| `backend/test/jornada-publica-qr.e2e-spec.ts` | E2E | R2/R6/R7 convertidos/adicionados como regressao automatizada |
| `docs/sessions/2026-06-23/RELATORIO_SPRINT_2_7_1_HARDENING_RECURSOS_RELACIONADOS.md` | Documentacao | Este relatorio |

## Testes Executados

### Lint

```bash
npm run lint
```

Resultado:

```text
0 errors, 159 warnings pre-existentes
```

### Build

```bash
npm run build
```

Resultado:

```text
OK
```

### Jornada publica QR

Primeira execucao no sandbox:

```bash
npx jest --config ./test/jest-e2e.json --testPathPattern=jornada-publica-qr --runInBand
```

Resultado interno:

```text
25 passed, 25 total
```

Observacao: o Jest terminou com `EPERM` ao abrir `backend/logs/*.log` no sandbox.

Execucao final fora do sandbox:

```bash
npx jest --config ./test/jest-e2e.json --testPathPattern=jornada-publica-qr --runInBand
```

Resultado:

```text
PASS test/jornada-publica-qr.e2e-spec.ts
Test Suites: 1 passed, 1 total
Tests: 25 passed, 25 total
```

Casos relevantes:

- `CLIENTE consulta comanda pública via QR` -> `200`.
- `Comanda pública é acessível por UUID independente do x-tenant-id (capability)` -> `200`.
- `CLIENTE cria pedido público na comanda` -> `201`.
- `CLIENTE não cria pedido público com produto de outro tenant (R7 corrigido)` -> `404`.
- `Pedido público em comanda de outro tenant exige produto do tenant da comanda` -> `404`.
- `CLIENTE atualiza comanda para ponto de entrega` -> `200`.
- `CLIENTE não atualiza ponto de entrega para outro tenant (R2 corrigido)` -> `400`.
- `CLIENTE não atualiza comanda para mesa de outro tenant via PATCH /local (R6 corrigido)` -> `400`.
- `CLIENTE não atualiza comanda para ponto de outro tenant via PATCH /local (R6 corrigido)` -> `400`.

### Jornada operacional com papeis reais

Primeira execucao no sandbox:

```bash
npx jest --config ./test/jest-e2e.json --testPathPattern=jornada-operacional-papeis-reais --runInBand
```

Resultado interno:

```text
32 passed, 32 total
```

Observacao: o Jest terminou com `EPERM` ao abrir `backend/logs/*.log` no sandbox.

Execucao final fora do sandbox:

```bash
npx jest --config ./test/jest-e2e.json --testPathPattern=jornada-operacional-papeis-reais --runInBand
```

Resultado:

```text
PASS test/jornada-operacional-papeis-reais.e2e-spec.ts
Test Suites: 1 passed, 1 total
Tests: 32 passed, 32 total
```

## Resultado

| Criterio | Status |
|---|---|
| R2 corrigido | OK |
| R6 corrigido | OK |
| R7 corrigido | OK |
| QR continua funcionando | OK |
| Eventos/capability URL preservados | OK |
| `publicAccessToken` preservado | OK |
| `jornada-publica-qr` passa | OK, 25/25 |
| `jornada-operacional-papeis-reais` passa | OK, 32/32 |
| lint passa | OK |
| build passa | OK |
| relatorio gerado | OK |

## Regressoes Encontradas

Nenhuma regressao funcional encontrada.

Observacoes nao bloqueantes:

- Redis/BullMQ avisou que a eviction policy esta `allkeys-lru` e deveria ser `noeviction`.
- As execucoes E2E dentro do sandbox passaram todos os testes, mas falharam ao finalizar por `EPERM` nos arquivos de log. As duas suites foram repetidas fora do sandbox e passaram.

## Riscos Remanescentes

- R4: `PATCH /comandas/:id/ponto-entrega` ainda nao limpa `mesa`. Decisao pendente de produto, com evidencia tecnica favorecendo Mesa XOR PontoEntrega.
- R8: `GET /paginas-evento/ativa/publica` retorna pagina ativa sem tenant explicito; fora do escopo desta sprint.
- UUID continua sendo capability URL e deve continuar tratado como segredo operacional de baixa friccao, conforme decisao da Sprint 2.7.

## Proxima Sprint Recomendada

Sprint 2.7.2 - Decisao e correcao controlada do R4.

Objetivo sugerido:

1. Produto confirmar formalmente Mesa XOR PontoEntrega.
2. Se confirmado, alterar `updatePontoEntrega()` para limpar `mesa`.
3. Adicionar E2E validando que `PATCH /comandas/:id/ponto-entrega` deixa somente `pontoEntrega`.
4. Garantir que portal cliente, cozinha e pedidos prontos continuam mostrando local corretamente.
