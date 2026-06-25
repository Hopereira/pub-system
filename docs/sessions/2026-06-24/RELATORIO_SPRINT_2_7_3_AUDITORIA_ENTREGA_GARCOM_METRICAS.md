# RELATORIO_SPRINT_2_7_3 — Auditoria do Fluxo Operacional de Entrega, Garçom e Métricas

**Data:** 2026-06-24
**Sprint:** 2.7.3 — Auditoria Operacional Completa
**Tipo:** Auditoria pura (zero alterações de código, testes, banco ou infra)
**Status:** FINALIZADO
**Fontes:** Código-fonte real (backend + frontend), docs/current/CAPABILITIES.md, docs/current/REGRAS_NEGOCIO.md

---

## 1. Escopo da Auditoria

Módulos auditados integralmente:

| Módulo | Arquivos lidos |
|--------|---------------|
| `pedido` | `pedido.entity.ts`, `pedido.service.ts`, `pedido.controller.ts`, `pedido-analytics.service.ts`, `pedido-analytics.controller.ts` |
| `item-pedido` | `item-pedido.entity.ts`, `retirada-item.entity.ts`, `deixar-no-ambiente.dto.ts` |
| `gateway` | `pedidos.gateway.ts` |
| `analytics` | `analytics.service.ts`, `analytics.controller.ts` |
| `medalha` | `medalha.entity.ts`, `medalha-garcom.entity.ts`, `medalha.service.ts`, `medalha.controller.ts`, `medalha.scheduler.ts`, `tipo-medalha.enum.ts`, `nivel-medalha.enum.ts` |
| `turno` | `turno-funcionario.entity.ts`, `turno.service.ts` |
| `frontend` | `/garcom/page.tsx`, `/garcom/ranking/page.tsx` |
| `docs` | `CAPABILITIES.md`, `REGRAS_NEGOCIO.md` |

---

## 2. Inventário Completo de Dados Persistidos

### 2.1 ItemPedido — Campos de Rastreabilidade

```
status: PedidoStatus        ← Status atual do item
iniciadoEm: timestamp       ← Momento EM_PREPARO
prontoEm: timestamp         ← Momento PRONTO
quaseProntoEm: timestamp    ← Momento QUASE_PRONTO (sinal antecipado)
retiradoEm: timestamp       ← Momento RETIRADO (garçom pegou)
entregueEm: timestamp       ← Momento ENTREGUE (garçom entregou ao cliente)

retiradoPorGarcomId: UUID   ← FK → Funcionario (quem retirou do ambiente)
garcomEntregaId: UUID        ← FK → Funcionario (quem entregou ao cliente)

ambienteRetiradaId: UUID    ← FK → Ambiente (de onde foi retirado/deixado)

tempoPreparoMinutos: int    ← iniciadoEm → prontoEm
tempoReacaoMinutos: int     ← prontoEm → retiradoEm (velocidade do garçom)
tempoEntregaMinutos: int    ← prontoEm → entregueEm (tempo total)
tempoEntregaFinalMinutos: int ← retiradoEm → entregueEm (última milha)
motivoCancelamento: varchar ← Se CANCELADO
```

**CAMPOS AUSENTES (gaps críticos para métricas):**
- ❌ `deixadoNoAmbienteEm: timestamp` — DEIXADO_NO_AMBIENTE não tem timestamp
- ❌ `deixadoPorGarcomId: UUID` — Quem marcou DEIXADO_NO_AMBIENTE não é registrado
- ❌ `turnoId: UUID` — Não há FK do item ao turno do garçom no momento

### 2.2 RetiradaItem — Tabela de Histórico (`retiradas_itens`)

Tabela separada registrada em CADA retirada:

```
id: UUID (PK)
tenantId: UUID
itemPedidoId: UUID (FK → ItemPedido CASCADE)
garcomId: UUID (FK → Funcionario CASCADE)
ambienteId: UUID (FK → Ambiente CASCADE)
retiradoEm: timestamp
tempoReacaoMinutos: int (nullable)
observacao: text (nullable)
createdAt: timestamp (CreateDateColumn)
```

**Propósito:** Permite rastrear múltiplas retiradas do mesmo item (histórico auditável).
Preenchida em `pedidoService.retirarItem()` sempre que status passa para RETIRADO.

### 2.3 Pedido — Campos de Rastreabilidade

```
entreguePorId: UUID (FK → Funcionario) ← Garçom que entregou o pedido inteiro
entregueEm: timestamp                  ← Quando o pedido foi entregue
tempoTotalMinutos: int                 ← Tempo total (criação → entrega)
criadoPorId: UUID                      ← Garçom que criou o pedido (se via garçom)
criadoPorTipo: 'GARCOM' | 'CLIENTE'
```

### 2.4 TurnoFuncionario (`turnos_funcionario`)

```
id: UUID (PK)
tenantId: UUID
funcionarioId: UUID (FK → Funcionario CASCADE)
checkIn: timestamp
checkOut: timestamp (nullable)
horasTrabalhadas: int (nullable, minutos)
ativo: boolean (default: true)
eventoId: UUID (nullable, FK → Evento)
criadoEm: timestamp
```

**Índice:** `idx_turno_funcionario_ativo (funcionarioId, ativo)` — busca rápida de turno ativo.

---

## 3. Respostas às 25 Perguntas Obrigatórias

### Bloco A — Responsabilidade

**1. O sistema registra qual garçom pegou o pedido?**
**SIM** — `ItemPedido.retiradoPorGarcomId` (FK → Funcionario) + tabela `retiradas_itens.garcomId`.
Registrado em PATCH `/pedidos/item/:id/retirar`.

**2. O sistema registra qual garçom entregou?**
**SIM (dois campos distintos):**
- `ItemPedido.garcomEntregaId` — garçom que fez a entrega final do item
- `Pedido.entreguePorId` — garçom associado ao pedido inteiro
Registrado em PATCH `/pedidos/item/:id/marcar-entregue`.

**3. O sistema registra qual garçom marcou retirado?**
**SIM** — é o mesmo que pegou o pedido. `ItemPedido.retiradoPorGarcomId` e `RetiradaItem.garcomId` registram quem executou o RETIRADO.

**4. O sistema registra qual garçom marcou cliente não encontrado?**
**NÃO** — `DeixarNoAmbienteDto` tem apenas `motivo?: string`. Nenhum `garcomId` é passado nem armazenado. Não há campo `deixadoPorGarcomId` em `ItemPedido`. **Esta é uma lacuna crítica para auditoria operacional.**

---

### Bloco B — Tempo

**5. Existe timestamp de preparo?**
**SIM (dois timestamps):**
- `ItemPedido.iniciadoEm` → momento de início (EM_PREPARO)
- `ItemPedido.prontoEm` → momento de conclusão (PRONTO)
- `ItemPedido.tempoPreparoMinutos` → campo calculado e persistido

**6. Existe timestamp de retirada?**
**SIM:**
- `ItemPedido.retiradoEm` → timestamp no próprio item
- `RetiradaItem.retiradoEm` → timestamp na tabela de histórico

**7. Existe timestamp de entrega?**
**SIM:**
- `ItemPedido.entregueEm` → timestamp no item
- `Pedido.entregueEm` → timestamp no pedido

**8. Existe timestamp de cliente não encontrado?**
**NÃO** — Não existe campo `deixadoNoAmbienteEm` em `ItemPedido`. O status DEIXADO_NO_AMBIENTE é registrado, mas sem timestamp próprio. Possível inferência via `prontoEm` (limite superior) mas imprecisa.

**9. Existe timestamp de deixar no ambiente?**
**NÃO** — Mesmo caso da pergunta 8. O momento exato em que o garçom marcou "cliente não encontrado" não está persistido. **Segunda lacuna crítica.**

---

### Bloco C — Métricas Calculáveis

**10. É possível calcular as seguintes métricas apenas com os dados atuais?**

| Métrica | Possível? | Base de dados | Observação |
|---------|-----------|---------------|-----------|
| **Pedidos entregues por garçom** | **SIM** | `ItemPedido.retiradoPorGarcomId` + `RetiradaItem.garcomId` | Já implementado em `AnalyticsService.getRankingGarcons()` e `getEstatisticasGarcom()` |
| **Tempo médio de entrega** | **SIM** | `tempoReacaoMinutos`, `tempoEntregaFinalMinutos`, `tempoEntregaMinutos` | 3 granularidades distintas disponíveis |
| **Taxa de sucesso** | **PARCIALMENTE** | Contar ENTREGUE vs total itens atribuídos | Não há campo explícito de "tentativas". Proxy via `retiradoPorGarcomId IS NOT NULL` |
| **Taxa de cliente não encontrado** | **PARCIALMENTE** | Contar status=DEIXADO_NO_AMBIENTE por período | Não se sabe POR QUAL GARÇOM (sem `deixadoPorGarcomId`) |
| **Produtividade por turno** | **PARCIALMENTE** | Turno tem `checkIn`/`checkOut`, itens têm `retiradoEm` | Não há FK `item → turno`, mas possível join por janela temporal |

---

### Bloco D — Fluxo Operacional

**11. Todos os garçons veem todos os pedidos?**
**SIM** — GET `/pedidos` retorna todos os pedidos do tenant. Todos os garçons autenticados do mesmo tenant têm acesso. Não há filtro por garçom no endpoint de listagem.

**12. Todos os garçons veem quem assumiu um pedido?**
**PARCIALMENTE** — O campo `retiradoPorGarcomId` é persistido, mas a tela `/garcom/page.tsx` não exibe essa informação em tempo real. O payload do WebSocket `status_atualizado` inclui o pedido completo com itens, que por sua vez carregam `retiradoPorGarcom`, mas a UI atual não renderiza isso na lista de prontos.

**13. Um pedido pode ser assumido por mais de um garçom?**
**SIM (por design do modelo):**
- `retiradoPorGarcomId` → garçom A retirou do ambiente
- `garcomEntregaId` → garçom B pode entregar ao cliente
Ambos campos são independentes. Não há restrição que impeça garçons diferentes para cada etapa.

**14. Existe trava de posse (lock)?**
**NÃO** — Não existe campo `assumidoPorId` nem estado de "em rota" antes de RETIRADO. Dois garçons podem chamar `retirarItem` para o mesmo item simultaneamente. O segundo salvamento sobrescreve `retiradoPorGarcomId` silenciosamente. **Risco de race condition.**

**15. Existe transferência de entrega?**
**NÃO** — Não há endpoint `PATCH /item/:id/transferir` nem estado de "em trânsito com garçom X". A única mudança de responsável possível é implícita: garçom A retira, garçom B entrega.

---

### Bloco E — Cliente Não Encontrado

**16. Quem marca?**
Garçom autenticado com turno ativo via PATCH `/pedidos/item/:id/deixar-no-ambiente`. Roles permitidas: `ADMIN`, `GARCOM`. Porém **o garcomId do executante não é capturado** no corpo da requisição nem no service.

**17. Onde fica registrado?**
Em `ItemPedido`:
- `status = 'DEIXADO_NO_AMBIENTE'`
- `ambienteRetiradaId` = ambiente de preparo do ponto de entrega ou da mesa
Nenhum campo de garçom ou timestamp dedicado.

**18. O cliente recebe aviso?**
**SIM (com bug)** — WebSocket emite `item_deixado_no_ambiente` para room `comanda_${comanda.id}`. O frontend em `/acesso-cliente/[comandaId]` exibe banner animado. Porém a room usada (`comanda_${comanda.id}`) está no formato antigo — sem tenantId — então **o cliente público não recebe via WebSocket** (formato correto seria `public_comanda_${tenantId}_${comandaId}`). O alerta só aparece ao recarregar ou quando outro evento atualiza a comanda.

**19. O pedido vai para retirada?**
**NÃO** — O item fica em DEIXADO_NO_AMBIENTE permanentemente. Não há endpoint para "cliente retirou do ambiente" que avance o status. O fluxo está truncado.

**20. O pedido permanece rastreável?**
**PARCIALMENTE** — Status, ambiente de retirada e ambiente do produto ficam persistidos. Porém sem timestamp de quando ocorreu e sem identificação de qual garçom executou.

---

### Bloco F — Deixado no Ambiente

**21. Existe status específico?**
**SIM** — `PedidoStatus.DEIXADO_NO_AMBIENTE = 'DEIXADO_NO_AMBIENTE'` no enum.

**22. Existe evento WebSocket?**
**SIM (com bug de room)** — `pedidosGateway.server.to('comanda_${comanda.id}').emit('item_deixado_no_ambiente', {...})`. Room incorreta — clientes públicos não recebem.

**23. Existe confirmação do cliente?**
**NÃO** — Não há fluxo de confirmação, endpoint de "retirei do ambiente" nem mudança de status após DEIXADO_NO_AMBIENTE.

**24. Existe retirada posterior?**
**NÃO** — DEIXADO_NO_AMBIENTE é um status terminal no modelo atual. Não há transição para ENTREGUE nem RETIRADO_PELO_CLIENTE.

**25. Existe auditoria?**
**PARCIALMENTE** — O item mantém `status`, `ambienteRetiradaId`, e o ambiente relacionado. A tabela `retiradas_itens` NÃO é preenchida em `deixarNoAmbiente` (só é preenchida em `retirarItem`). Portanto o histórico de "quem deixou, quando" está ausente.

---

## 4. Respostas Objetivas Finais

### O sistema já suporta ranking de garçons?
**SIM**

Implementado e operacional:
- `AnalyticsService.getRankingGarcons()` — cálculo de pontos, SLA, velocidade
- `GET /analytics/garcons/ranking?periodo=hoje|semana|mes` — endpoint funcional
- `GET /analytics/garcons/:id/estatisticas` — estatísticas individuais
- Frontend `/garcom/ranking` — tela completa com pódio, tabela, período, gráfico de evolução
- Feature guard `Feature.ANALYTICS` (plano PRO)

Limitação: `tendencia` (subindo/descendo/estável) está hardcoded como `'estavel'` — não compara com ranking anterior.

---

### O sistema já suporta medalhas?
**SIM (com implementação parcial)**

Implementado:
- `Medalha` entity + `MedalhaGarcom` entity (tabelas `medalhas`, `medalhas_garcons`)
- 6 tipos: VELOCISTA, MARATONISTA, PONTUAL, MVP, CONSISTENTE, ROOKIE
- 3 níveis: (enum `NivelMedalha` — valores exatos a verificar)
- `MedalhaScheduler` roda a cada 5 minutos — verifica e concede medalhas automaticamente
- `MedalhaService.verificarNovasMedalhas()` — engine de concessão
- Frontend `/garcom/ranking` — exibe medalhas conquistadas e progresso das próximas
- Feature guard `Feature.MEDALHAS` (plano PRO)

Não implementado (TODO no código):
- PONTUAL, MVP, CONSISTENTE têm `verificarRequisitos()` retornando `false` — só VELOCISTA, MARATONISTA e ROOKIE funcionam
- Emissão WebSocket ao conquistar medalha (`// TODO: Emitir evento WebSocket`)
- Reset de medalhas diárias `resetarMedalhasDiarias()` é um stub vazio

---

### O sistema já suporta SLA?
**SIM**

Definição atual de SLA: **reação < 2 minutos** (prontoEm → retiradoEm < 2min).

Implementado:
- `ItemPedido.tempoReacaoMinutos` persistido em RETIRADO
- `AnalyticsService.getPerformanceGarcons()` calcula `percentualSLA` por garçom
- `AnalyticsService.getRankingGarcons()` aplica **bônus de pontos** para SLA ≥ 90% e ≥ 95%
- `AnalyticsService.getEstatisticasGarcom()` retorna `percentualSLA` individual
- Frontend `/garcom/ranking` exibe `percentualSLA` como métrica principal
- Penalidade: tempo médio de reação > 5min desconta pontos do ranking

Limitação: SLA é definido como único threshold fixo (2min) sem configurabilidade por tenant.

---

### O sistema já possui dados suficientes para ranking, medalhas e SLA?
**SIM, com duas lacunas críticas**

Dados disponíveis e suficientes:
- ✅ `retiradoPorGarcomId` — autoria da retirada
- ✅ `garcomEntregaId` — autoria da entrega
- ✅ `tempoReacaoMinutos` — velocidade de reação
- ✅ `tempoEntregaFinalMinutos` — última milha
- ✅ `tempoEntregaMinutos` — tempo total
- ✅ `retiradas_itens` — histórico de auditoria de retiradas
- ✅ Turno com `checkIn`/`checkOut`/`horasTrabalhadas`

Lacunas que limitam auditoria completa:
- ❌ `deixadoPorGarcomId` ausente → taxa de "cliente não encontrado por garçom" não é calculável
- ❌ `deixadoNoAmbienteEm` ausente → tempo entre PRONTO e DEIXADO_NO_AMBIENTE não é calculável

---

### O que está faltando?

| # | Gap | Impacto para métricas futuras |
|---|-----|------------------------------|
| G1 | **`deixadoPorGarcomId`** em ItemPedido | Impossível rankear garçons por taxa de "cliente não encontrado" |
| G2 | **`deixadoNoAmbienteEm`** em ItemPedido | Impossível calcular tempo entre PRONTO e DEIXADO_NO_AMBIENTE |
| G3 | **RetiradaItem NÃO preenchida em `deixarNoAmbiente`** | Histórico de auditoria incompleto — garçom que "desistiu" não aparece no log |
| G4 | **Race condition em `retirarItem`** sem trava de posse | Dois garçons podem sobrescrever `retiradoPorGarcomId` silenciosamente |
| G5 | **Tendência de ranking hardcoded** (`'estavel'`) | Ranking não mostra evolução real entre períodos |
| G6 | **3 de 6 tipos de medalha não implementados** (PONTUAL, MVP, CONSISTENTE) | Gamificação incompleta para os tipos mais motivadores |
| G7 | **WebSocket de medalha conquistada ausente** (TODO) | Garçom não recebe notificação em tempo real ao conquistar medalha |
| G8 | **`resetarMedalhasDiarias` é stub vazio** | MVP do Dia não reseta à meia-noite |
| G9 | **SLA threshold não configurável** (fixo em 2min) | Tenants com operações diferentes não podem ajustar |
| G10 | **Turno não vinculado a itens** (sem FK `item → turno`) | Produtividade por turno requer join temporal — frágil a turnos que cruzam meia-noite |

---

### O WebSocket atual é suficiente?
**PARCIALMENTE — com bug crítico**

O que funciona:
- ✅ `item_retirado` → room `tenant_X` (funcionários em tempo real)
- ✅ `item_entregue` → room `tenant_X` + `comanda_X_Y` (funcionários + cliente)
- ✅ `status_atualizado` → room `tenant_X` + room pública da comanda
- ✅ Isolamento por tenant (JWT para funcionários, publicAccessToken para clientes)

O que está quebrado ou ausente:
- ❌ **`item_deixado_no_ambiente`** usa room `comanda_${comanda.id}` (formato antigo/incorreto) → cliente público NÃO recebe
- ❌ **`medalha_conquistada`** não emitido (TODO no código)
- ❌ **Garçom não recebe notificação de mudança de local** pelo cliente (WebSocket emite `comanda_atualizada`, mas tela do garçom não processa isso para atualizar localização de entrega na lista de prontos)

Para métricas em tempo real (ranking ao vivo, pontuação ao vivo), o WebSocket atual não tem eventos de analytics. O ranking é carregado via polling (refresh manual ou `useEffect` com `periodo`).

---

### Alterar localização dinâmica pode impactar métricas?
**SIM**

**Justificativa detalhada:**

1. **`ambienteRetiradaId` em ItemPedido** é preenchido com base na localização DA COMANDA no momento da retirada ou do "deixar no ambiente". Se a localização mudar DEPOIS da retirada, o campo histórico não é alterado (imutável após o fato). Sem risco retroativo.

2. **Risco prospectivo:** Se um garçom vê item PRONTO para Mesa 5 e o cliente muda para PontoEntrega 3 ANTES da retirada:
   - O garçom vai para o ambiente errado (risco operacional)
   - Ao executar `retirarItem`, o `ambienteRetiradaId` será registrado como o ambiente do produto (não da comanda), então o campo histórico permanece correto para fins de métricas
   - **A métrica de `tempoReacaoMinutos` será inflacionada** pelo tempo extra de deslocamento ao local errado

3. **`deixarNoAmbiente`** usa `comanda.pontoEntrega.ambientePreparoId` OU `comanda.mesa.ambiente` no momento da execução. Se a localização mudou, o ambiente registrado reflete a nova localização — consistente com a realidade operacional.

4. **Ranking e pontuação:** `tempoReacaoMinutos` é o principal fator de SLA e pontuação. Mudanças de local que aumentam o tempo de deslocamento do garçom penalizam o ranking de forma injusta se o garçom não foi notificado da mudança. **Implementar notificação em tempo real de mudança de local protege a integridade das métricas.**

---

## 5. Fluxos Mapeados Completos

### 5.1 Fluxo de Entrega — Caminho Feliz

```
[Cozinha marca PRONTO]
    │
    ├── ItemPedido.prontoEm = NOW()
    ├── ItemPedido.tempoPreparoMinutos = prontoEm - iniciadoEm
    ├── WebSocket → tenant_X: 'status_atualizado'
    └── WebSocket → comanda pública: 'status_atualizado'
            │
[Garçom vê item PRONTO na tela /garcom]
    │
    ├── VALIDAÇÃO: item.status === 'PRONTO'
    ├── VALIDAÇÃO: garcom tem turno ativo (TurnoFuncionario.ativo === true)
    │
[PATCH /pedidos/item/:id/retirar { garcomId }]
    │
    ├── ItemPedido.status = 'RETIRADO'
    ├── ItemPedido.retiradoEm = NOW()
    ├── ItemPedido.retiradoPorGarcomId = garcomId
    ├── ItemPedido.ambienteRetiradaId = produto.ambiente.id
    ├── ItemPedido.tempoReacaoMinutos = retiradoEm - prontoEm
    ├── RetiradaItem (insert): garcomId, ambienteId, retiradoEm, tempoReacaoMinutos
    ├── WebSocket → tenant_X: 'item_retirado'
    └── WebSocket → tenant_X: 'status_atualizado'
            │
[Garçom entrega ao cliente]
    │
[PATCH /pedidos/item/:id/marcar-entregue { garcomId }]
    │
    ├── VALIDAÇÃO: item.status === 'RETIRADO'
    ├── VALIDAÇÃO: garcom tem turno ativo
    │
    ├── ItemPedido.status = 'ENTREGUE'
    ├── ItemPedido.entregueEm = NOW()
    ├── ItemPedido.garcomEntregaId = garcomId
    ├── ItemPedido.tempoEntregaFinalMinutos = entregueEm - retiradoEm
    ├── ItemPedido.tempoEntregaMinutos = entregueEm - prontoEm
    ├── WebSocket → tenant_X: 'item_entregue'
    ├── WebSocket → tenant_X: 'status_atualizado'
    └── WebSocket → comanda_X_Y: 'item_entregue'
```

### 5.2 Fluxo de Retirada — Cliente Não Encontrado

```
[Garçom chega ao local, cliente não está]
    │
[PATCH /pedidos/item/:id/deixar-no-ambiente { motivo? }]
    │
    ├── VALIDAÇÃO: item.status === 'PRONTO'
    │
    ├── Resolve ambienteRetirada:
    │       Se comanda.pontoEntrega: usa pontoEntrega.ambientePreparoId
    │       Se comanda.mesa: usa mesa.ambiente
    │
    ├── ItemPedido.status = 'DEIXADO_NO_AMBIENTE'
    ├── ItemPedido.ambienteRetiradaId = ambienteRetirada.id
    │
    ├── ❌ NÃO registra: deixadoPorGarcomId
    ├── ❌ NÃO registra: deixadoNoAmbienteEm
    ├── ❌ NÃO insere em RetiradaItem
    │
    ├── WebSocket → 'comanda_${comanda.id}': 'item_deixado_no_ambiente'  ⚠️ ROOM INCORRETA
    │
    └── Status permanece DEIXADO_NO_AMBIENTE para sempre (sem transição)
```

### 5.3 Fluxo do Garçom — Visão Operacional

```
[Login]
    │
[Check-in obrigatório para operar]
    │
    └── TurnoFuncionario: {checkIn, ativo: true, eventoId opcional}

[/garcom — painel principal]
    ├── GET /pedidos/prontos → lista de pedidos com localização
    ├── WebSocket subscribed: 'status_atualizado', 'novo_pedido' (tenant room)
    ├── Vê pódio de prontos em tempo real
    └── Pode retirar e entregar itens

[/garcom/ranking — painel de gamificação]
    ├── GET /analytics/garcons/ranking?periodo=...
    ├── GET /analytics/garcons/:id/estatisticas?periodo=...
    ├── GET /medalhas/garcom/:id
    ├── GET /medalhas/garcom/:id/progresso
    └── Exibe: pódio, tabela, estatísticas pessoais, medalhas, próximas conquistas

[Checkout ao fim do turno ou automático após 8h]
    └── TurnoFuncionario: {checkOut, horasTrabalhadas, ativo: false}
```

---

## 6. Modelo de Pontuação do Ranking

Fórmula implementada em `AnalyticsService.getRankingGarcons()`:

```
pontos = totalEntregas × 10          (base: 10 pts por entrega)
       + entregasRapidas × 5         (bônus: < 2min de reação)
       + volumeBonus                 (≥20: +50, ≥50: +100, ≥100: +200)
       + slaBonus                    (≥95%: +100, ≥90%: +50)
       - penalidade                  (tempo médio reação > 5min: -10pts por minuto excedente)
```

Máximo negativo: `Math.max(pontos, 0)` — nunca fica negativo.

---

## 7. Riscos de Regressão se Localização Dinâmica for Alterada

| Alteração hipotética | Campo de métrica em risco | Impacto |
|---------------------|--------------------------|---------|
| Mudar `ambienteRetiradaId` em `deixarNoAmbiente` para usar `ambienteAtendimento` do ponto | `MedalhaService.calcularEstatisticas()` usa `retiradoPorGarcomId`, não `ambienteRetiradaId` — **sem impacto direto** | Baixo |
| Emitir evento adicional de mudança de local via WebSocket | Garçom recebe atualização em tela — protege métricas de `tempoReacaoMinutos` | **Positivo** — reduz penalidade injusta |
| Corrigir room do `item_deixado_no_ambiente` | Cliente recebe alerta correto em tempo real | **Positivo** — não afeta métricas |
| Adicionar `deixadoPorGarcomId` + `deixadoNoAmbienteEm` | Habilita cálculo de taxa de "não encontrado" por garçom | **Positivo** — expande métricas |
| Adicionar estado de "em rota" (trava de posse) | `retiradoPorGarcomId` seria preenchido mais cedo | Pode alterar `tempoReacaoMinutos` — **revisar fórmula** |

---

## 8. Resumo de Status por Funcionalidade

| Funcionalidade | Status | Observação |
|----------------|--------|-----------|
| Ranking de garçons | ✅ Implementado | Falta tendência dinâmica |
| Medalhas | ⚠️ Parcial | 3/6 tipos funcionam; sem WebSocket; sem reset |
| SLA (< 2min) | ✅ Implementado | Threshold fixo, não configurável |
| Estatísticas individuais | ✅ Implementado | Por garçom, por período |
| Performance por ambiente | ✅ Implementado | Via `AnalyticsController` |
| Produtos mais/menos vendidos | ✅ Implementado | |
| Auditoria de retirada | ✅ Implementado | Tabela `retiradas_itens` |
| Auditoria de entrega | ✅ Implementado | `garcomEntregaId` + `entregueEm` |
| Auditoria de "não encontrado" | ❌ Ausente | Sem garcomId, sem timestamp |
| Produtividade por turno | ⚠️ Parcial | Join temporal possível mas sem FK direto |
| Notificação WebSocket de medalha | ❌ Ausente | TODO no código |
| Trava de posse de item | ❌ Ausente | Race condition possível |
| Transferência de responsabilidade | ❌ Ausente | Não há endpoint |
| Status DEIXADO_NO_AMBIENTE → ENTREGUE | ❌ Ausente | Status terminal sem saída |

---

## 9. Conclusão

O sistema possui uma **infraestrutura de métricas sólida e mais avançada do que o esperado**, com ranking, medalhas, SLA, múltiplos timestamps de rastreabilidade e histórico de retiradas. Esses dados estão bem preservados e não serão impactados negativamente por alterações no fluxo de localização dinâmica.

As **duas lacunas críticas** para completar a auditoria operacional são:
1. `deixadoPorGarcomId` + `deixadoNoAmbienteEm` em `ItemPedido` (2 campos)
2. Inserção em `retiradas_itens` em `deixarNoAmbiente`

O **bug WebSocket do `item_deixado_no_ambiente`** (room incorreta) é o único item que, se corrigido, impacta a experiência do cliente mas não afeta nenhuma métrica armazenada.

**Nenhum código foi alterado durante esta sprint.**

---

*Relatório gerado por auditoria completa de código — Sprint 2.7.3*
*Zero alterações de código, testes, banco ou configuração.*
