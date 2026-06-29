# Relatorio Micro Sprint 3.8.5 - Divergencia Card/Modal do Ponto de Entrega

## Objetivo

Corrigir a divergencia em `/garcom/mapa-visual` onde o modal do ponto de entrega mostrava `Comandas abertas: 2`, mas o card do mesmo ponto continuava verde com badge `0`.

## Diagnostico

O modal ja estava correto porque, ao clicar no ponto, a pagina `frontend/src/app/(protected)/garcom/mapa-visual/page.tsx` chama diretamente:

- `getComandasByPontoEntrega(ponto.id)` na linha 89
- `setComandasPonto(comandas)` na linha 90
- renderiza `comandasPonto.length` na linha 269

O card estava errado porque usa o objeto `ponto` renderizado por `MapaVisual.tsx`, vindo de `mapa.pontosEntrega` apos o merge entre:

- `/mesas/mapa/visualizar`, via `mapaService.getMapa(ambienteId)`
- `/pontos-entrega/ambiente/:ambienteId`, via `getPontosByAmbiente(ambienteId)`

A divergencia ocorria no merge em `frontend/src/components/mapa/MapaVisual.tsx`: quando `pontoMapa` nao existia ou nao casava por `id`, os campos operacionais caiam para zero:

- `comandasAbertas = pontoMapa?.comandasAbertas ?? 0`
- `pedidosProntos = pontoMapa?.pedidosProntos ?? 0`

Com isso, o card mostrava `0`, enquanto o modal buscava a fonte correta no clique e mostrava `2`.

## Fluxo de Dados Auditado

### Card do mapa

1. API: `mapaService.getMapa(ambienteId)` busca `/mesas/mapa/visualizar`.
2. API: `getPontosByAmbiente(ambienteId)` busca os pontos configurados do ambiente.
3. React Query: nao existe neste fluxo.
4. Estado: `MapaVisual` guarda tudo em `const [mapa, setMapa]`.
5. Merge: `pontosAmbiente.map(...)` monta `pontosEntrega` para `setMapa`.
6. Render: `pontosFiltrados.map((ponto) => ...)` usa `ponto.comandasAbertas` para cor, `data-ocupado` e badge.

### Modal do ponto

1. Clique: `onPontoClick?.(ponto)` envia o objeto do card para a pagina.
2. API: `handlePontoClick` chama `getComandasByPontoEntrega(ponto.id)`.
3. Estado: a pagina guarda o resultado em `comandasPonto`.
4. Render: o modal mostra `comandasPonto.length`.

## Correcao

Sem alterar backend, services, DTOs, cache, WebSocket, banco, entidades ou modal, o `MapaVisual.tsx` passou a reaproveitar a mesma fonte de verdade do modal para preencher os campos ja existentes do card:

- `comandasAbertas = comandas.length`
- `pedidosProntos = contarPedidosProntos(comandas)`

Esses valores sao gravados no mesmo objeto `ponto` que ja alimentava o card. Nao foi criado novo modelo, novo endpoint ou estado paralelo.

Para evitar rajada de requisicoes em tenants com varios pontos de entrega, o detalhamento por ponto e carregado em lotes com concorrencia maxima de 4 chamadas. O total continua sendo uma chamada por ponto, pois nao existe endpoint bulk no frontend atual e o objetivo era reaproveitar a fonte factual ja usada pelo modal.

Se `getComandasByPontoEntrega(ponto.id)` falhar para um ponto, o erro e isolado naquele ponto e o mapa preserva o fallback vindo de `/mesas/mapa/visualizar`; a tela nao quebra inteira.

## Regras Preservadas

- Badge principal do ponto: `comandasAbertas`.
- Estado ocupado do ponto: `comandasAbertas > 0`.
- Alerta discreto de pedido pronto: `pedidosProntos > 0`.
- Filtro `Prontos`: continua usando `pedidosProntos`.
- Mesas: comportamento preservado.
- Modal: nao alterado.

## Arquivos Modificados

| Arquivo | Alteracao |
| --- | --- |
| `frontend/src/components/mapa/MapaVisual.tsx` | Enriquecimento do ponto com a mesma fonte do modal (`getComandasByPontoEntrega`) para `comandasAbertas` e `pedidosProntos`. |
| `docs/sessions/2026-06-29/RELATORIO_MICRO_SPRINT_3_8_5_DIVERGENCIA_CARD_MODAL_PONTO_ENTREGA.md` | Relatorio da auditoria e correcao. |

## Validacoes

| Comando | Resultado | Observacao |
| --- | --- | --- |
| `npm --prefix frontend run lint` | Passou | 0 erros; warnings preexistentes no frontend. |
| `npm --prefix frontend run typecheck` | Passou | `tsc --noEmit` sem erros. |
| `npm --prefix frontend run build` | Passou | Primeira tentativa falhou por rede ao baixar Google Fonts; segunda tentativa com acesso externo liberado passou. |

## Estado Esperado

- Cenario 1: `0` comandas -> ponto verde, badge `0`.
- Cenario 2: `2` comandas -> ponto ocupado, badge `2`.
- Cenario 3: `2` comandas e pedido `PRONTO` -> badge `2` e alerta vermelho discreto.
- Cenario 4: modal aberto -> contador do card e `Comandas abertas` do modal convergem para o mesmo total.
