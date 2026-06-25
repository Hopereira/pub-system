# Relatorio Sprint 2.7 - Auditoria do Modelo Capability-URL

Data: 2026-06-23

Classificacao: [ARQUITETURA] [SEGURANCA] [MULTI-TENANT] [AUDITORIA] [DECISAO TECNICA]

## Objetivo

Auditar o modelo de seguranca das rotas publicas baseadas em UUID, especialmente `GET /comandas/:id/public`, para decidir se o R3 e uma vulnerabilidade ou uma caracteristica intencional do produto.

Esta sprint foi exclusivamente de auditoria, arquitetura e documentacao. Nenhum codigo de producao, teste, migration, banco, Docker, `.env`, guard, controller ou service foi alterado.

## Arquivos Auditados

- `docs/sessions/2026-06-22/RELATORIO_SPRINT_2_6_1_CORRECAO_R1_COMANDA_FECHADA.md`
- `docs/sessions/2026-06-22/RELATORIO_SPRINT_2_6_2_CORRECAO_R5_PEDIDO_AUTENTICADO_COMANDA_FECHADA.md`
- `backend/src/modulos/comanda/comanda.controller.ts`
- `backend/src/modulos/comanda/comanda.service.ts`
- `backend/src/modulos/comanda/entities/comanda.entity.ts`
- `backend/src/modulos/pedido/pedido.controller.ts`
- `backend/src/modulos/pedido/pedido.service.ts`
- `backend/src/modulos/pedido/pedidos.gateway.ts`
- `backend/src/common/public-comanda/public-comanda-token.service.ts`
- `backend/src/modulos/produto/produto.controller.ts`
- `backend/src/modulos/produto/produto.service.ts`
- `backend/src/modulos/mesa/mesa.controller.ts`
- `backend/src/modulos/mesa/mesa.service.ts`
- `backend/src/modulos/ponto-entrega/ponto-entrega.controller.ts`
- `backend/src/modulos/ponto-entrega/ponto-entrega.service.ts`
- `backend/src/modulos/cliente/cliente.controller.ts`
- `backend/src/modulos/cliente/cliente.service.ts`
- `backend/src/modulos/evento/evento.controller.ts`
- `backend/src/modulos/evento/evento.service.ts`
- `backend/src/modulos/pagina-evento/pagina-evento.controller.ts`
- `backend/src/modulos/pagina-evento/pagina-evento.service.ts`
- `backend/src/modulos/avaliacao/avaliacao.controller.ts`
- `backend/src/modulos/avaliacao/avaliacao.service.ts`
- `backend/src/auth/password-reset.controller.ts`
- `backend/src/modulos/plan/plan.controller.ts`
- `backend/src/modulos/payment/payment.controller.ts`
- `backend/src/modulos/legal/legal-versions.controller.ts`
- `backend/src/modulos/external-alerts/external-alerts.controller.ts`
- `backend/src/modulos/operations/internal-operations-alerts.controller.ts`
- `frontend/src/services/api.ts`
- `frontend/src/services/comandaService.ts`
- `frontend/src/services/pedidoService.ts`
- `frontend/src/services/produtoService.ts`
- `frontend/src/services/eventoService.ts`
- `frontend/src/services/paginaEventoService.ts`
- `frontend/src/hooks/useComandaSubscription.ts`
- `frontend/src/app/(protected)/garcom/qrcode-comanda/page.tsx`
- `frontend/src/app/(cliente)/acesso-cliente/[comandaId]/page.tsx`
- `frontend/src/app/(cliente)/portal-cliente/[comandaId]/page.tsx`
- `frontend/src/app/(cliente)/cardapio/[comandaId]/page.tsx`
- `frontend/src/app/(cliente)/cardapio/[comandaId]/CardapioClientPage.tsx`
- `frontend/src/app/(publico)/recuperar-comanda/page.tsx`
- `frontend/src/app/entrada/[eventoId]/page.tsx`
- `frontend/src/app/entrada/[eventoId]/EntradaClienteFormulario.tsx`
- `frontend/src/app/evento/[id]/page.tsx`
- `frontend/src/app/evento/[id]/EventoClientPage.tsx`
- `frontend/src/app/(protected)/dashboard/admin/agenda-eventos/AgendaEventosClientPage.tsx`
- `frontend/src/components/paginas-evento/PaginaEventoQrCodeDialog.tsx`

## Rotas Publicas Encontradas

| Rota | UUID | Tenant Filter | Token Publico | Seguranca |
| ---- | ---- | ------------- | ------------- | --------- |
| `POST /clientes` | Nao | Nao | Nao | Cliente global por CPF, desenho intencional fora do tenant operacional |
| `POST /clientes/rapido` | Nao | Nao | Nao | Cliente global por CPF, desenho intencional |
| `GET /clientes/by-cpf` | Nao | Nao | Nao | Consulta publica de cliente global por CPF |
| `GET /produtos/publicos/cardapio` | Nao | Sim | Nao | Modelo A: tenant via `x-tenant-id`, slug, request ou contexto |
| `GET /mesas/publicas/livres` | Nao | Sim | Nao | Modelo A: tenant via `x-tenant-id` ou slug |
| `GET /pontos-entrega/publicos/ativos` | Nao | Sim | Nao | Modelo A: tenant via `x-tenant-id` ou slug |
| `GET /eventos/publicos` | Nao | Sim | Nao | Modelo A: lista publica filtrada por tenant |
| `GET /eventos/publicos/:id` | Sim | Nao | Nao | Modelo B: UUID da agenda de evento funciona como capability URL |
| `GET /paginas-evento/ativa/publica` | Nao | Nao confiavel | Nao | Busca primeira pagina ativa sem filtro de tenant; risco arquitetural separado |
| `GET /paginas-evento/:id/public` | Sim | Nao | Nao | Modelo B: UUID da pagina de evento funciona como capability URL |
| `POST /comandas` | Usa UUIDs de cliente/mesa/ponto/evento | Derivado | Nao | Rota publica deriva tenant de `paginaEventoId`, `eventoId`, `mesaId` ou contexto; valida mesa/ponto/evento contra tenant no create |
| `GET /comandas/recuperar?q=` | UUID ou CPF | Nao | Nao | Recuperacao publica de comanda aberta por UUID ou CPF |
| `GET /comandas/:id/public` | Sim | Nao | Emite, nao exige | Modelo B: UUID da comanda funciona como capability URL; retorna `publicAccessToken` para socket |
| `PATCH /comandas/:id/local` | Sim | Nao | Nao | Modelo B para comanda, mas aceita `mesaId`/`pontoEntregaId` sem validar tenant do recurso relacionado |
| `PATCH /comandas/:id/ponto-entrega` | Sim | Nao | Nao | Modelo B para comanda, mas aceita ponto de entrega cross-tenant e nao limpa mesa |
| `GET /comandas/:id/agregados` | Sim | Nao | Nao | Modelo B: agregados por UUID da comanda |
| `POST /pedidos/cliente` | Usa `comandaId` | Derivado da comanda | Nao | Modelo B: pedido publico autorizado pela posse do UUID da comanda; status ABERTA ja validado desde Sprint 2.6.1 |
| `POST /avaliacoes` | Usa `comandaId` | Derivado da comanda | Nao | Avaliacao publica por UUID da comanda fechada |
| `GET /senha/validar-token` | Token proprio | Nao | Nao | Fluxo de reset/setup de senha, fora do modelo QR |
| `POST /senha/definir` | Token proprio | Nao | Nao | Fluxo de reset/setup de senha, fora do modelo QR |
| `POST /senha/recuperar` | Nao | Nao | Nao | Fluxo de reset por email, fora do modelo QR |
| `GET /plans/public` | Nao | Nao | Nao | Conteudo publico institucional |
| `GET /plans/features` | Nao | Nao | Nao | Conteudo publico institucional |
| `POST /payments/webhooks/:gateway` | Nao | Nao | Secret de gateway | Webhook publico por necessidade tecnica, autenticado por assinatura/token |
| `GET /legal/current-versions` | Nao | Nao | Nao | Conteudo publico institucional |
| `POST /internal/alerts/*` | Nao | Nao | Secret interno | Endpoint publico apenas no guard JWT; protegido por header secret |
| `POST /internal/operations/*` | Nao | Nao | Secret interno | Endpoint publico apenas no guard JWT; protegido por header secret |

## Fluxo QR Encontrado

### QR de comanda

1. O garcom acessa `frontend/src/app/(protected)/garcom/qrcode-comanda/page.tsx`.
2. A tela lista comandas por rota autenticada `GET /comandas`.
3. O QR gerado aponta para:

   `https://host/acesso-cliente/{comandaId}`

4. A pagina `frontend/src/app/(cliente)/acesso-cliente/[comandaId]/page.tsx` usa `useComandaSubscription(comandaId)`.
5. O hook chama `getPublicComandaById(comandaId)`.
6. O service chama:

   `GET /comandas/{comandaId}/public`

7. O backend executa `ComandaController.findPublicOne()`.
8. O controller chama `ComandaService.findPublicOne(id)`.
9. O service usa `comandaRepository.rawRepository.findOne({ where: { id } })`.
10. Nao ha filtro de tenant na leitura HTTP.
11. A resposta inclui dados publicos da comanda e um `publicAccessToken` emitido a partir de `tenantId` e `comandaId`.
12. O frontend usa esse token para `join_comanda` no WebSocket.

Conclusao: o QR de comanda usa UUID. O token nao esta no QR e nao e exigido para a leitura HTTP inicial.

### QR de evento de agenda

1. O admin gera QR em `frontend/src/app/(protected)/dashboard/admin/agenda-eventos/AgendaEventosClientPage.tsx`.
2. O QR aponta para:

   `https://host/entrada/{eventoId}`

3. A pagina `frontend/src/app/entrada/[eventoId]/page.tsx` chama `getPublicEventoById(eventoId)`.
4. O service chama:

   `GET /eventos/publicos/{eventoId}`

5. O backend executa `EventoService.findPublicOne(id)` sem filtro de tenant.
6. O formulario cria/recupera cliente e chama `POST /comandas` com `eventoId` e opcionalmente `paginaEventoId`.
7. `ComandaService.create()` deriva o tenant do evento/pagina/mesa e cria a comanda nesse tenant.

Conclusao: o QR de entrada tambem usa UUID como capability URL.

### QR de pagina de evento

1. `PaginaEventoQrCodeDialog` gera URL:

   `https://host/evento/{paginaEventoId}`

2. A pagina `frontend/src/app/evento/[id]/page.tsx` chama `getPublicPaginaEvento(id)`.
3. O service chama:

   `GET /paginas-evento/{id}/public`

4. `PaginaEventoService.findOnePublic(id)` busca a pagina por UUID sem tenant.
5. O formulario chama `POST /comandas` com `paginaEventoId`.
6. `ComandaService.create()` deriva o tenant da pagina de evento.

Conclusao: pagina de evento tambem depende de UUID publico sem token.

## Uso do PublicAccessToken

Existe campo/servico de token publico: sim.

Onde e gerado:

- `backend/src/common/public-comanda/public-comanda-token.service.ts`
- `ComandaService.findPublicOne()` emite `publicAccessToken` quando retorna a comanda publica.

Onde e validado:

- `backend/src/modulos/pedido/pedidos.gateway.ts`
- O evento WebSocket `join_comanda` exige `{ comandaId, publicAccessToken }` para cliente publico sem JWT.

E usado atualmente:

- Sim, para assinatura WebSocket publica da comanda.

Esta abandonado:

- Nao. Esta ativo no realtime.

Foi substituido pelo UUID:

- Parcialmente. Para HTTP REST publico, o UUID continua sendo o mecanismo de autorizacao. Para WebSocket, o token publico e o mecanismo atual de autorizacao.

O token nao protege atualmente:

- `GET /comandas/:id/public`
- `POST /pedidos/cliente`
- `PATCH /comandas/:id/local`
- `PATCH /comandas/:id/ponto-entrega`
- `GET /comandas/:id/agregados`
- `POST /avaliacoes`

## Modelo de Seguranca Atual

O sistema possui tres modelos publicos distintos:

1. Modelo A - Tenant aware por contexto/header/slug:

   - `GET /produtos/publicos/cardapio`
   - `GET /mesas/publicas/livres`
   - `GET /pontos-entrega/publicos/ativos`
   - `GET /eventos/publicos`

2. Modelo B - Capability URL por UUID:

   - `GET /comandas/:id/public`
   - `POST /pedidos/cliente`
   - `GET /comandas/:id/agregados`
   - `PATCH /comandas/:id/local`
   - `PATCH /comandas/:id/ponto-entrega`
   - `GET /eventos/publicos/:id`
   - `GET /paginas-evento/:id/public`
   - `POST /avaliacoes`

3. Modelo C - Identidade publica/global:

   - `POST /clientes`
   - `POST /clientes/rapido`
   - `GET /clientes/by-cpf`
   - `GET /comandas/recuperar` por CPF

O Modelo B nao e acidental. Ha comentarios e testes indicando que `PaginaEventoService.findOnePublic()` usa `rawRepository` sem tenant por ser usado em QR Code, e `EventoService.findPublicOne()` tambem assume UUID publico para `/entrada/[id]`.

## Impacto em Eventos

Eventos e paginas de evento dependem diretamente do modelo capability URL.

Fluxos publicos dependentes:

- `/entrada/{eventoId}` usa `GET /eventos/publicos/:id`.
- `/evento/{paginaEventoId}` usa `GET /paginas-evento/:id/public`.
- Ambos podem abrir comanda publica por `POST /comandas`, que deriva tenant a partir de `eventoId` ou `paginaEventoId`.

Capability URL ja e usado em eventos:

- Sim. O `eventoId` e o `paginaEventoId` ficam na URL publica/QR.

Existe risco de quebra se mudar o modelo:

- Sim. Tornar `publicAccessToken` obrigatorio para esses endpoints quebraria QRs ja emitidos e os fluxos atuais `/entrada/:eventoId`, `/evento/:id`, `/portal-cliente/:comandaId`, `/acesso-cliente/:comandaId` e recuperacao de comanda, salvo migracao planejada com compatibilidade.

## Avaliacao de Multi-Tenant

### Rotas tenant-aware

- Produtos publicos: tenant obrigatorio via request/context/header/slug; sem tenant retorna vazio.
- Mesas livres: tenant obrigatorio via request/header/slug; sem tenant retorna vazio.
- Pontos de entrega ativos: tenant obrigatorio via request/header/slug; sem tenant retorna vazio.
- Lista de eventos publicos: tenant obrigatorio; sem tenant retorna vazio.

### Rotas que ignoram tenant por capability URL

- Comanda publica por UUID.
- Pedido publico por comanda UUID.
- Agregados por comanda UUID.
- Evento publico por UUID.
- Pagina de evento publica por UUID.
- Avaliacao por comanda UUID.

### Rotas que derivam tenant do recurso

- `POST /comandas` deriva tenant de `paginaEventoId`, `eventoId`, `mesaId` ou contexto.
- `POST /pedidos/cliente` deriva `tenantId` da comanda.
- `POST /avaliacoes` deriva `tenantId` da comanda.

### Pontos problematicos encontrados

- `PATCH /comandas/:id/ponto-entrega` busca a comanda por UUID e busca o ponto de entrega por UUID sem garantir `pontoEntrega.tenantId === comanda.tenantId`.
- `PATCH /comandas/:id/local` tem a mesma classe de risco para `mesaId` e `pontoEntregaId`.
- `PATCH /comandas/:id/ponto-entrega` nao limpa `mesa`, mantendo os dois locais associados.
- `POST /pedidos/cliente` carrega produtos por `rawRepository.find` sem filtro de tenant. Como o pedido herda tenant da comanda, isso pode permitir item com produto de outro tenant se o UUID do produto for conhecido.
- `GET /paginas-evento/ativa/publica` retorna a primeira pagina ativa sem filtro de tenant; este comportamento nao e capability URL, pois nao ha UUID na entrada, e deve ser tratado separadamente.

## R3 e Bug?

Nao, considerando o escopo exato do R3:

`GET /comandas/:id/public retorna comanda de qualquer tenant por UUID`

O comportamento e consistente com o modelo B atual. O QR de comanda, o portal do cliente, o acompanhamento de pedido, eventos de entrada e paginas de evento foram implementados esperando acesso publico por UUID sem tenant.

R3 deve ser reclassificado como decisao arquitetural oficial: capability URL.

Isso nao elimina riscos em rotas publicas. O problema real nao e a ausencia de `tenantId` em `GET /comandas/:id/public` isoladamente, e sim a falta de limites claros para o modelo capability URL, especialmente quando uma mutacao publica aceita UUIDs de recursos relacionados controlados pelo cliente.

## Avaliacao Arquitetural

### Capability URL e intencional?

SIM.

Justificativa: o modelo aparece em comanda, evento e pagina de evento. Ha uso direto em QR Code no frontend e comentarios/testes no backend indicando leitura publica por UUID para QR.

### UUID e considerado segredo?

SIM, no desenho atual do REST publico.

Justificativa: a posse do UUID da comanda/evento/pagina e usada como autorizacao para leitura ou entrada no fluxo publico.

Observacao: UUID nao deve ser tratado como segredo forte. Ele tem alta entropia, mas vaza por URL, historico, logs, prints, QR impresso, referer e compartilhamento. Portanto e aceitavel como capability URL operacional, mas exige superficie publica pequena, respostas minimizadas, rate limit e validacoes rigorosas de recursos relacionados.

### publicAccessToken deveria ser obrigatorio?

NAO imediatamente para REST.

Justificativa: tornar o token obrigatorio agora quebraria QRs e URLs existentes, pois o token nao esta no QR. O token hoje e emitido depois do `GET /comandas/:id/public` e protege o WebSocket.

Recomendacao: manter obrigatorio no WebSocket, como ja esta, e planejar migracao futura para URL publica tokenizada se o produto exigir sigilo mais forte.

### R3 e bug?

NAO.

R3 e uma caracteristica intencional do modelo de capability URL atual.

### Qual recomendacao?

Opcao A - Manter capability URL.

Justificativa tecnica:

- Preserva os QRs e URLs ja emitidos.
- E coerente com os fluxos atuais de comanda, evento e pagina de evento.
- Evita migracao de alto risco antes de estabilizar riscos funcionais mais objetivos.
- Permite corrigir R2/R4 sem redesenhar autenticacao publica.

Condicoes para oficializar a Opcao A:

- Documentar que UUID publico autoriza acesso somente ao recurso raiz da URL.
- Validar tenant em todo recurso relacionado enviado no body.
- Minimizar dados retornados por endpoints publicos.
- Aplicar rate limit nas rotas publicas sensiveis.
- Manter `publicAccessToken` obrigatorio no WebSocket.
- Avaliar tokenizacao futura como hardening, nao como correcao emergencial de R3.

## Riscos

Riscos remanescentes atuais:

- R2: `PATCH /comandas/:id/ponto-entrega` aceita ponto de entrega de outro tenant.
- R4: `PATCH /comandas/:id/ponto-entrega` nao limpa mesa.
- R6 recomendado: `PATCH /comandas/:id/local` aceita `mesaId` ou `pontoEntregaId` de outro tenant.
- R7 recomendado: `POST /pedidos/cliente` pode aceitar `produtoId` de outro tenant, pois carrega produtos publicamente sem filtro por `comanda.tenantId`.
- R8 recomendado: `GET /paginas-evento/ativa/publica` nao e capability URL e retorna pagina ativa sem tenant explicito.

Riscos mitigados previamente:

- R1: `POST /pedidos/cliente` rejeita comanda `FECHADA` ou `PAGA`.
- R5: `POST /pedidos` autenticado rejeita comanda `FECHADA` ou `PAGA`.

## Proxima Sprint Recomendada

Sprint 2.8 - Limites do Capability URL em mutacoes publicas.

Prioridade sugerida:

1. Corrigir R2 em `PATCH /comandas/:id/ponto-entrega`, exigindo `pontoEntrega.tenantId === comanda.tenantId`.
2. Corrigir R4 no mesmo metodo, limpando `mesa`/`mesaId` ao definir `pontoEntrega`.
3. Auditar/corrigir `PATCH /comandas/:id/local` para validar `mesaId` e `pontoEntregaId` contra `comanda.tenantId`.
4. Auditar/corrigir `POST /pedidos/cliente` para garantir que todos os `produtoId` pertencem ao mesmo tenant da comanda.
5. Decidir se `GET /paginas-evento/ativa/publica` deve exigir tenant/slug ou ser removida/substituida por rota por UUID.

## Resultado

Decisao registrada:

- R3 nao e bug.
- Capability URL por UUID e o modelo arquitetural atual para QR de comanda, evento e pagina de evento.
- `publicAccessToken` existe e esta ativo, mas protege WebSocket, nao REST.
- Nao deve haver correcao imediata para obrigar tenant em `GET /comandas/:id/public`.
- As proximas correcoes devem focar nos riscos de recursos relacionados cross-tenant e consistencia de local da comanda.
