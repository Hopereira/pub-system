# Relatorio - Auditoria Regra de Pontuacao do Ranking

Data da auditoria: 2026-07-02

## 1. Formula atual encontrada

O ranking geral e calculado em `AnalyticsService.getRankingGarcons`, exposto por `GET /analytics/garcons/ranking`.

Formula atual do ranking:

```text
pontos =
  totalEntregas * 10
+ entregasRapidas * 5
+ bonusVolume
+ bonusSLA
- penalidadeAtraso

bonusVolume:
  totalEntregas >= 20  => +50
  totalEntregas >= 50  => +100 adicional
  totalEntregas >= 100 => +200 adicional

bonusSLA:
  percentualSLA >= 95 => +100
  percentualSLA >= 90 => +50

penalidadeAtraso:
  se tempoMedioReacao > 5:
    floor(tempoMedioReacao - 5) * 10

pontos finais:
  max(pontos, 0), arredondado
```

Observacao importante: a tela "Meu Desempenho" do GARCOM nao recebe `pontos` do endpoint de estatisticas. Quando nao ha ranking geral carregado, ela soma `estatisticas.evolucaoDiaria[].pontos`. Essa evolucao usa apenas:

```text
pontosDoDia = entregasDoDia * 10 + entregasRapidasDoDia * 5
```

Ou seja, a pontuacao mostrada para GARCOM pode nao ser a mesma pontuacao do ranking.

## 2. Campos usados

| Metrica | Campo/fonte | Formula atual | Periodo aplicado? | Usada no ranking? | Usada em Meu Desempenho? |
|---|---|---|---|---|---|
| Pontos | Runtime em `AnalyticsService`; nao vem de coluna de banco | Ranking: `entregas*10 + rapidas*5 + volume + SLA - atraso`; Estatisticas/evolucao: `entregas*10 + rapidas*5` | Ranking: sim; Estatisticas totais: sim; Evolucao: ultimos 7 dias dentro do conjunto ja filtrado | Sim | Sim, mas por fallback parcial quando GARCOM nao tem ranking geral |
| Entregas | `ItemPedido.status = ENTREGUE`, `entregueEm`, `garcomEntrega`/`garcomEntregaId` | Contagem de itens entregues atribuidos ao garcom | Sim, via `entregueEm >= dataInicio` | Sim | Sim |
| Tempo medio | `tempoReacaoMinutos` para o card "Tempo Medio"; `tempoEntregaFinalMinutos` tambem retorna, mas nao e exibido no card principal | Media dos itens com valor nao nulo | Sim | Sim | Sim |
| SLA | Derivado de `tempoReacaoMinutos < 2` | `entregasRapidas / itensComReacao * 100` | Sim | Sim | Sim |
| Reacao | `tempoReacaoMinutos`, calculado no fluxo `PRONTO -> RETIRADO` | Media aritmetica; rapido se `< 2` minutos | Sim | Sim | Sim |
| Medalhas | `medalhas`, `medalhas_garcom`; service separado | Reconhecimento por requisitos proprios; nao entra na formula de pontos | Progresso usa recortes proprios; medalhas conquistadas sao historicas | Nao; ranking retorna `medalhas: []` TODO | Sim como bloco separado, se feature habilitada |

## 3. Diferenca entre ranking e estatisticas

Ranking geral:

- Metodo: `AnalyticsService.getRankingGarcons`.
- Endpoint: `GET /analytics/garcons/ranking`.
- Acesso: ADMIN e GERENTE.
- Retorna `pontos`.
- Usa bonus de volume, bonus de SLA e penalidade por tempo medio de reacao.

Estatisticas do garcom:

- Metodo: `AnalyticsService.getEstatisticasGarcom`.
- Endpoint: `GET /analytics/garcons/:id/estatisticas`.
- Acesso: ADMIN, GERENTE e GARCOM, com GARCOM limitado ao proprio usuario.
- Nao retorna `pontos` total.
- Retorna `evolucaoDiaria[].pontos` com formula parcial: entrega + rapidez.

Frontend:

- ADMIN/GERENTE chamam ranking geral e estatisticas.
- GARCOM nao chama ranking geral; portanto, na tela de GARCOM, o card "Pontos" cai no fallback de `evolucaoDiaria.reduce(...)`.
- Resultado: GARCOM ve pontos sem bonus de SLA, sem bonus de volume e sem penalidade por atraso; ADMIN/GERENTE veem ranking com esses componentes.

## 4. Como periodo e aplicado

Ranking e estatisticas aceitam `periodo = hoje | semana | mes`.

Regras atuais:

- `hoje`: de hoje 00:00:00 ate agora.
- `semana`: ultimos 7 dias corridos.
- `mes`: ultimos 30 dias corridos.
- O filtro e apenas `entregueEm >= dataInicio`; nao ha `dataFim` explicito alem do momento atual.

Observacoes:

- A tela troca `periodo` e recarrega dados por `useEffect`.
- Para ADMIN/GERENTE, a selecao automatica do garcom ocorre depois que o ranking chega; pode haver uma segunda chamada para estatisticas do garcom selecionado.
- O titulo do podio diz "Podio do Dia" mesmo quando o periodo selecionado e semana ou mes.

## 5. Por que os numeros dos prints aparecem

Caso A: `20 entregas`, `265 pontos`, `69.5min`, `65% SLA`.

- Pela formula parcial das estatisticas, isso e possivel:
  - 20 entregas = 200 pontos.
  - 65% SLA em 20 entregas com reacao equivale a 13 entregas rapidas.
  - 13 entregas rapidas * 5 = 65.
  - Total parcial = 265.
- Pela formula completa do ranking, se `69.5min` for tempo medio de reacao, nao fecha:
  - base 200 + rapidez 65 + volume 50 = 315.
  - SLA 65% nao da bonus.
  - penalidade por atraso: `floor(69.5 - 5) * 10 = 640`.
  - total final iria para `0` por `max(pontos, 0)`.
- Conclusao: `265` parece vir da tela GARCOM/fallback de estatisticas, nao do ranking completo, ou o `69.5min` exibido nao e o mesmo tempo usado pela penalidade.

Caso B: `2 entregas`, `30 pontos`, `0.5min`, `100% SLA`.

- Pela formula parcial das estatisticas, fecha exatamente:
  - 2 entregas * 10 = 20.
  - 2 rapidas * 5 = 10.
  - Total = 30.

Caso C: `2 entregas`, `130 pontos`, `0.5min`, `100% SLA`.

- Pela formula completa do ranking, fecha exatamente:
  - 2 entregas * 10 = 20.
  - 2 rapidas * 5 = 10.
  - SLA 100% = +100.
  - Total = 130.

Conclusao dos prints: a diferenca nao precisa ser explicada por banco, cache ou periodo. Ela e explicada por duas formulas diferentes sendo usadas em telas/contextos diferentes.

## 6. Inconsistencias encontradas

1. Ranking e Meu Desempenho nao usam a mesma formula de pontos.

2. O endpoint de estatisticas nao retorna `pontos` total nem breakdown, forçando o frontend a reconstruir pontos com uma formula parcial.

3. O nome "SLA" significa, na pratica, "percentual de reacoes abaixo de 2 minutos"; nao mede a entrega final nem o prazo total ao cliente.

4. "Tempo Medio" na tela principal usa `tempoMedioReacaoMinutos`, nao `tempoMedioEntregaFinalMinutos`. Isso pode confundir, porque o backend tambem calcula tempo final.

5. O ranking considera item entregue por `garcomEntrega`, nao pedido inteiro. Ja outros relatorios de performance usam `pedido.entreguePor`, podendo gerar numeros diferentes em dashboards.

6. Cliente retirou pode pontuar para garcom hoje quando o executor e GARCOM, porque `marcarComoRetiradoPeloCliente` seta `garcomEntregaId = executorId`. Assim o item passa a entrar no ranking/estatisticas como `ENTREGUE` por esse garcom.

7. Item deixado no ambiente nao entra enquanto esta `DEIXADO_NO_AMBIENTE`, mas entra depois que for convertido para `ENTREGUE` pelo fluxo de retirada pelo cliente se `garcomEntregaId` for preenchido.

8. Pedido cancelado nao entra, porque o filtro exige `status = ENTREGUE`.

9. Entregas de outro garcom tendem a ser bloqueadas no fluxo normal de entrega, pois apenas quem retirou pode marcar como entregue. Ainda assim, o ranking confia totalmente no `garcomEntregaId` gravado.

10. Medalhas sao separadas da pontuacao. O ranking retorna `medalhas: []` com TODO, e o service de medalhas calcula progresso/conquista separadamente.

## 7. Regra oficial recomendada

Recomendacao de produto: manter regra simples, explicavel e unica para ranking e estatisticas.

```text
Pontuacao do garcom no periodo =
  entregasValidas * 10
+ entregasDentroSLA * 5
+ entregasMuitoRapidas * 5
- penalidades
```

Definicoes recomendadas:

- Entrega valida: item com `status = ENTREGUE`, `garcomEntregaId` preenchido, entregue no periodo, e fluxo de entrega feito pelo garcom ao cliente.
- Garcom que entregou pontua.
- Garcom que so retirou nao pontua entrega; pode ter metrica de reacao separada.
- Cliente retirou: 0 pontos para garcom.
- Pedido/item cancelado: 0 pontos.
- Item deixado no ambiente: 0 pontos enquanto nao entregue ao cliente; se o cliente retirou sozinho, 0 pontos de entrega para garcom.
- SLA deve ter definicao explicita, por exemplo: reacao ate 2 minutos apos `prontoEm`.
- Medalhas devem ficar como reconhecimento visual, sem alterar pontos, salvo decisao explicita de produto.
- Pontos devem sempre ser calculados por periodo selecionado: hoje, semana e mes.
- Pontos acumulados historicos, se desejados, devem aparecer em bloco separado e com rotulo proprio.

Alternativa mais proxima da recomendacao informada:

```text
Entrega concluida pelo garcom: +10
Entrega dentro do SLA: +5
Entrega muito rapida: +5
Atraso grave: sem bonus, ou penalidade explicita se produto aprovar
Cliente retirou: 0
Pedido cancelado: 0
Medalha: reconhecimento visual, nao altera pontos
```

## 8. UX recomendada para GARCOM

Adicionar bloco "Como sua pontuacao e calculada?" em Meu Desempenho.

Conteudo recomendado enquanto a formula atual nao for alterada:

```text
Sua pontuacao considera entregas concluidas no periodo selecionado.
Hoje existem bonus por reacao rapida, SLA alto e volume no ranking geral.
Esta tela deve usar a mesma regra do ranking para evitar diferencas.
Retiradas feitas pelo proprio cliente devem ser identificadas separadamente.
```

Breakdown esperado:

```text
Entregas validas: X
Pontos por entrega: X * 10 = A
Entregas rapidas: Y * 5 = B
Bonus de SLA: C
Bonus de volume: D
Penalidades: E
Total: T
```

Tambem separar rotulos:

- Tempo de reacao medio.
- Tempo de entrega final medio.
- SLA de reacao.

## 9. UX recomendada para ADMIN/GERENTE

Adicionar explicacao no ranking geral:

- Botao ou tooltip "Como calculamos?"
- Breakdown por garcom, especialmente no top 3 e tabela.
- Periodo selecionado visivel no titulo e no podio.
- Remover "Podio do Dia" fixo ou trocar para "Podio do periodo".
- Garantir que ranking e estatisticas do garcom selecionado usem o mesmo periodo e a mesma regra.

Exemplo de pergunta respondida pela UI:

```text
Por que este garcom esta em #1?
Porque no periodo selecionado ele teve:
12 entregas validas = 120 pontos
8 entregas rapidas = 40 pontos
SLA 96% = 100 pontos
Penalidades = 0
Total = 260 pontos
```

## 10. Patch minimo recomendado

Sem mudar a formula ainda, o patch minimo futuro deveria:

1. Centralizar a formula atual em uma funcao unica no backend, por exemplo `calcularPontuacaoGarcom`.
2. Fazer `getRankingGarcons` e `getEstatisticasGarcom` usarem a mesma funcao.
3. Retornar em `getEstatisticasGarcom`:
   - `pontos`
   - `breakdownPontuacao`
4. Retornar no ranking, por garcom:
   - `breakdownPontuacao`
5. Ajustar frontend para nunca recalcular pontos por conta propria.
6. Exibir o bloco de explicacao e breakdown no GARCOM.
7. Exibir explicacao/breakdown para ADMIN/GERENTE.
8. Corrigir texto do podio para respeitar periodo.
9. Decidir e implementar explicitamente a regra de "cliente retirou" antes de chamar isso de entrega valida do garcom.

Nao fazer no patch minimo:

- Migration.
- Alteracao de banco.
- Deploy manual.
- Alteracao em planos/cache.
- Alteracao em caixa ou pagamentos.

## 11. Testes necessarios

Backend:

- Entrega valida soma pontos.
- Cliente retirou nao pontua para garcom, se essa for a regra oficial aprovada.
- Pedido/item cancelado nao pontua.
- Item deixado no ambiente nao pontua enquanto nao for entrega valida.
- Periodo hoje/semana/mes filtra corretamente por `entregueEm`.
- SLA 100% gera pontuacao esperada.
- SLA baixo gera pontuacao esperada.
- Tempo medio de reacao acima do limite aplica penalidade, se a formula atual for mantida.
- Ranking e estatisticas retornam o mesmo total para o mesmo garcom e periodo.
- Breakdown soma exatamente o total retornado.

Frontend:

- GARCOM ve explicacao da pontuacao.
- GARCOM ve breakdown.
- ADMIN/GERENTE veem explicacao.
- Trocar hoje/semana/mes atualiza pontos, entregas, SLA e tempos juntos.
- O frontend nao soma `evolucaoDiaria` para substituir pontuacao total quando o backend retornar `pontos`.
- Podio/tabela mostram o periodo correto.

