# Sprint 3.8 — Auditoria dos Modelos de Entrada do Cliente

**Data:** 2026-06-25  
**Classificação:** [DOMÍNIO] [CLIENTE] [QR CODE] [MESA] [COMANDA] [GARÇOM] [RC1]  
**Prioridade:** ALTA  

---

## 1. Objetivo

Auditar quais dos três modelos reais de entrada/abertura de comanda já existem no PubSystem e qual é o gap real, sem alterar código, banco, frontend, backend, rotas ou deploy.

---

## 2. Fontes Auditadas

### Documentação
- `docs/current/MAPA_DOMINIO_PUBSYSTEM.md`
- `docs/current/REGRAS_NEGOCIO.md`
- `docs/sessions/2026-06-22/RELATORIO_SPRINT_2_6_JORNADA_PUBLICA_QR_E2E.md`
- `docs/sessions/2026-06-23/RELATORIO_SPRINT_2_7_AUDITORIA_CAPABILITY_URL.md`
- `docs/sessions/2026-06-25/RELATORIO_SPRINT_3_7_2_REFATORACAO_IDENTIDADE_OPERACIONAL.md`

### Backend
- `backend/src/modulos/comanda/comanda.controller.ts`
- `backend/src/modulos/comanda/comanda.service.ts`
- `backend/src/modulos/mesa/mesa.controller.ts`
- `backend/src/modulos/mesa/mesa.service.ts`
- `backend/src/modulos/cliente/cliente.controller.ts`
- `backend/src/modulos/cliente/cliente.service.ts`
- `backend/src/modulos/pedido/pedido.controller.ts`
- `backend/src/modulos/pedido/pedido.service.ts`
- `backend/src/modulos/ponto-entrega/ponto-entrega.controller.ts`
- `backend/src/modulos/produto/produto.controller.ts`

### Frontend
- `frontend/src/app/(cliente)/acesso-cliente/[comandaId]/page.tsx`
- `frontend/src/app/(cliente)/portal-cliente/[comandaId]/page.tsx`
- `frontend/src/app/(cliente)/cardapio/[comandaId]/page.tsx`
- `frontend/src/app/comanda/[id]/page.tsx`
- `frontend/src/app/(protected)/garcom/novo-pedido/page.tsx`
- `frontend/src/app/(protected)/garcom/mapa/page.tsx`
- `frontend/src/app/(protected)/garcom/qrcode-comanda/page.tsx`
- `frontend/src/app/(protected)/dashboard/mapa/visualizar/page.tsx`
- `frontend/src/app/(publico)/recuperar-comanda/page.tsx`
- `frontend/src/app/evento/[id]/page.tsx` e `EventoClientPage.tsx`
- `frontend/src/app/entrada/[eventoId]/page.tsx` e `EntradaClienteFormulario.tsx`
- `frontend/src/components/mesas/MesaCard.tsx`
- `frontend/src/components/mesas/MapaMesasClient.tsx`
- `frontend/src/components/mesas/AbrirComandaModal.tsx`

### E2E
- `backend/test/jornada-publica-qr.e2e-spec.ts`
- `backend/test/jornada-operacional-papeis-reais.e2e-spec.ts`
- `backend/test/posse-entrega.e2e-spec.ts`
- `backend/test/deixado-no-ambiente.e2e-spec.ts`
- `backend/test/gerente-permissions.e2e-spec.ts`

---

## 3. Resumo Executivo

| Modelo | Existe? | Completo? | E2E? | Gap principal | Prioridade |
|---|---|---|---|---|---|
| **A — QR de Comanda** | Sim | Sim | Sim | Geração do QR é frontend-only; endpoints subjacentes estão cobertos | Baixa |
| **B — Garçom na Mesa** | Sim | Sim | Sim (fluxo básico) | Abrir comanda sem pedido depende do mapa de mesas; não há página dedicada de "abrir comanda + cliente" sem pedido | Média |
| **C — QR Fixo da Mesa** | **Não** | **Não** | **Não** | Faltam rota pública, página de acesso, QR estático e decisão de comanda compartilhada/individual | **Alta** |

**Decisão de classificação do QR de mesa:** `Não implementado, feature pós-RC1` — com ressalva crítica: a documentação/ajuda do sistema (e o marketing da landing page) afirma que o QR de mesa existe. Essa inconsistência precisa ser tratada antes do RC1, seja implementando a feature ou corrigindo a comunicação.

---

## 4. Modelo A — QR de Comanda na Entrada

O cliente recebe uma comanda (ou a cria uma entrada/evento) e acessa-a via QR Code que aponta para o UUID da comanda.

### 4.1 Perguntas obrigatórias

1. **Existe hoje?** Sim.
2. **Qual rota pública usa?**
   - Frontend: `/acesso-cliente/:comandaId` e `/portal-cliente/:comandaId`.
   - Backend: `GET /comandas/:id/public`.
3. **O QR aponta para `comandaId`?** Sim. O QR gerado em `frontend/src/app/(protected)/garcom/qrcode-comanda/page.tsx` usa `getUrlAcompanhamento(comandaId) => /acesso-cliente/{comandaId}`.
4. **A comanda precisa existir antes?** Sim. O QR é gerado a partir de uma comanda já existente.
5. **Cliente pode mudar de mesa depois?** Sim. O cliente pode usar `PATCH /comandas/:id/local` (público) para trocar mesa ou ponto de entrega, conforme coberto em `jornada-publica-qr.e2e-spec.ts` FASE 4.
6. **Cliente pode ficar avulso?** Sim. A comanda pode ser criada sem `mesaId` e sem `pontoEntregaId` (balcão). O backend aceita comanda sem mesa desde que tenha `clienteId`.
7. **Está coberto por E2E?** Sim. `backend/test/jornada-publica-qr.e2e-spec.ts` cobre `GET /comandas/:id/public`, `POST /pedidos/cliente`, `PATCH /comandas/:id/local` e a criação pública de comanda/evento.

### 4.2 Observação de segurança

O QR de comanda funciona como **capability URL**: quem possui o UUID da comanda acessa seus dados públicos. O `publicAccessToken` é emitido na resposta de `GET /comandas/:id/public` e protege apenas a inscrição WebSocket (`join_comanda`), conforme decisão da Sprint 2.7.

---

## 5. Modelo B — Garçom Aborda na Mesa

O cliente senta-se em uma mesa e o garçom abre a comanda para ele, podendo ou não lançar um pedido imediatamente.

### 5.1 Perguntas obrigatórias

1. **Existe hoje?** Sim.
2. **Garçom consegue cadastrar cliente?** Sim. A página `frontend/src/app/(protected)/garcom/novo-pedido/page.tsx` usa `criarClienteRapido` (`POST /clientes/rapido`) para cadastrar um cliente mínimo.
3. **Garçom consegue abrir comanda sem pedido?** Sim, **mas indiretamente**. O `frontend/src/components/mesas/MapaMesasClient.tsx` permite abrir uma comanda em uma mesa livre sem cliente e sem pedido (`abrirComanda({ mesaId })`). A página de novo pedido, por outro lado, exige cliente e itens.
4. **Garçom consegue abrir comanda vinculada à mesa?** Sim. `POST /comandas` aceita `mesaId` e valida se a mesa pertence ao tenant e está livre (quando não há cliente). O backend então marca a mesa como `OCUPADA`.
5. **Garçom consegue lançar pedido depois?** Sim. A página `comanda/[id]` (`frontend/src/app/comanda/[id]/page.tsx`) tem `AddItemDrawer` para adicionar itens a uma comanda aberta; a página `garcom/novo-pedido` também permite criar pedido com mesa selecionada.
6. **Mesa fica ocupada?** Sim. O `ComandaService.create()` altera `mesa.status` para `MesaStatus.OCUPADA` quando uma comanda é criada com `mesaId`. A mesa é liberada no fechamento (`fecharComanda`).
7. **Está coberto por E2E?** Parcialmente. `backend/test/jornada-operacional-papeis-reais.e2e-spec.ts` FASE 2 cria uma comanda com `mesaId` via `POST /comandas` e depois adiciona pedido via `POST /pedidos`. Não há E2E específico do fluxo frontend `garcom/novo-pedido`, mas a API subjacente está testada.

### 5.2 Observação de UX

O fluxo "abrir comanda na mesa + cadastrar cliente + ainda sem pedido" não tem uma página dedicada. Hoje o garçom precisa:
- Ou abrir a mesa no mapa (`/garcom/mapa`) e depois cadastrar cliente/vincular pedido;
- Ou iniciar pelo novo pedido, que já exige cliente e itens.

Isso não impede o modelo B, mas deixa a jornada menos direta quando o cliente ainda não sabe o que pedir.

---

## 6. Modelo C — QR Fixo da Mesa

O cliente senta-se em uma mesa e escaneia um QR Code estático vinculado àquela mesa, abrindo ou recuperando uma comanda.

### 6.1 Perguntas obrigatórias

1. **Existe hoje?** Não, como feature dedicada.
2. **Existe campo QR/token na mesa?** Não. A entidade `Mesa` possui apenas `id`, `numero`, `status`, `posicao`, `tamanho`, `rotacao`, `ambienteId` e `tenantId`. Não há campo de QR Code, token de mesa ou URL pública.
3. **Existe rota pública tipo `/mesa/:id/public`, `/mesas/:id/qr` ou `/acesso-mesa/:mesaId`?** Não. Não há rota pública que receba um `mesaId` e retorne/crie uma comanda.
4. **O QR de mesa criaria comanda automaticamente?** Não implementado. Contudo, a base técnica existe: `POST /comandas` (público) aceita `mesaId` e cria uma comanda vinculada à mesa, validando tenant e status.
5. **O QR de mesa recuperaria comanda aberta existente?** Não implementado. Existe `GET /comandas/mesa/:mesaId/aberta`, mas é **autenticado** (apenas staff). Não há versão pública.
6. **Como evitaria cliente errado entrar na comanda errada?** Não implementado. Seria necessário projetar: mostrar a mesa atual, permitir join apenas com consentimento (ou PIN/token) ou criar comanda individual.
7. **Como funcionaria com múltiplas comandas na mesma mesa?** Não implementado. O modelo de dados atual restringe a uma comanda aberta por mesa (`findAbertaByMesaId` retorna uma; criação com mesa ocupada é bloqueada). Para mesas compartilhadas com contas individuais, seria necessário desvincular a comanda da mesa ou permitir várias comandas abertas referenciando a mesma mesa.
8. **Como funcionaria com mesa ocupada?** Não implementado. Idealmente, o QR de mesa ocupada levaria o cliente à comanda aberta da mesa (compartilhada) ou ofereceria criar uma comanda individual (se o modelo permitir).
9. **Como funcionaria com comanda individual em mesa compartilhada?** Não implementado. Requer decisão de produto e provavelmente uma flag `ocupaMesa` ou uso de agregados/convites.
10. **É feature futura ou parte da RC1?** Recomendação: **feature pós-RC1**, com a ressalva de que a documentação/help atual vende a funcionalidade como existente. A inconsistência documental deve ser resolvida antes do RC1.

### 6.2 Construtos já disponíveis para Modelo C

| Construto | Disponível? | Onde |
|---|---|---|
| Criar comanda pública com `mesaId` | Sim | `POST /comandas` em `comanda.controller.ts` |
| Validar tenant e mesa livre | Sim | `ComandaService.create()` |
| Buscar comanda aberta por mesa | Sim, autenticado | `GET /comandas/mesa/:mesaId/aberta` |
| Gerar QR Code no frontend | Sim (biblioteca) | `qrcode.react` usado em `qrcode-comanda` e `PaginaEventoQrCodeDialog` |
| Rota pública de acesso por mesa | Não | — |
| Página de escolha (entrar/criar/ajuda) | Não | — |

---

## 7. Análise de Domínio

### 7.1 QR de comanda e QR de mesa são a mesma coisa?

**Não.**

- **QR de comanda** é um identificador de **recurso já existente** (a comanda). Aponta para `/acesso-cliente/:comandaId` ou `/portal-cliente/:comandaId`. Ele é dinâmico: cada comanda tem um QR diferente. Funciona como capability URL por UUID.
- **QR de mesa** é um identificador de **local** (a mesa). Apontaria para algo como `/acesso-mesa/:mesaId` ou `/mesa/:id/public`. Ele é estático: cada mesa tem um QR fixo. Ao escanear, o sistema precisa decidir se cria uma nova comanda ou junta o cliente à comanda aberta daquela mesa.

### 7.2 QR de mesa deve abrir uma comanda compartilhada?

**PENDENTE — depende do modelo de negócio do estabelecimento.**

- **Sim** para grupos/por mesa: uma mesa, uma comanda, várias pessoas pedindo juntas. É o modelo natural do PubSystem hoje (relação 1:1 entre mesa aberta e comanda).
- **Não** para contas individuais em mesa compartilhada: cada cliente escaneia a mesa e abre sua própria comanda. Requer mudança no modelo de dados (várias comandas abertas referenciando a mesa) ou desvinculação da mesa após a criação.

### 7.3 QR de mesa deve abrir uma comanda individual na mesa?

**PENDENTE.** A escolha afeta o schema e a UX:
- Comanda individual: exige múltiplas comandas abertas por mesa ou que a mesa não seja campo obrigatório de ocupação.
- Comanda compartilhada: mantém o modelo atual, mas exige mecanismo de convite/agregado para evitar que estranhos entrem na comanda de outra mesa.

### 7.4 O cliente deve escolher: entrar em comanda existente, criar comanda individual ou pedir ajuda ao garçom?

Recomendação de UX para o Modelo C, se implementado:
1. Cliente escaneia QR da mesa.
2. Sistema mostra a mesa e, se houver, a comanda aberta atual.
3. Se a mesa estiver livre: "Criar comanda nesta mesa".
4. Se a mesa estiver ocupada: opções de "Entrar nesta comanda" (com validação de segurança) ou "Criar comanda individual".
5. Sempre disponível: "Chamar garçom".

---

## 8. Riscos

| Risco | Severidade | Contexto | Mitigação atual | Mitigação recomendada |
|---|---|---|---|---|
| Cliente entrar em comanda de outra pessoa | Média | Modelo C não existe; se for implementado sem controle, o QR estático da mesa pode expor a comanda aberta | N/A | Exigir PIN/token ou confirmação visual para entrar em comanda ocupada; nunca expor UUID da comanda diretamente na URL de mesa |
| Múltiplas comandas na mesma mesa | Média | Modelo atual permite apenas uma comanda aberta por mesa | Bloqueio em `ComandaService.create()` | Decidir modelo de negócio antes de implementar; adicionar testes de concorrência |
| Mesa ocupada bloquear indevidamente | Média | Comanda aberta mantém mesa ocupada até o fechamento | Liberação em `fecharComanda` | Permitir liberação manual em caso de erro/ajuste; monitorar mesas ocupadas sem pedido |
| QR de mesa vazar acesso | Média | QR estático impresso é difícil de revogar | N/A | Usar token curto/rotativo opcional ou requerer PIN para entrar em comanda existente |
| Capability URL por mesa | Média | Se o QR de mesa for apenas UUID, qualquer um que tenha acesso físico ao QR pode manipular comandas | N/A | Adicionar rate limit, validação de IP/sessão e confirmação de identidade mínima (CPF ou nome) |
| Tenant isolation | Baixa | `POST /comandas` com `mesaId` já valida `mesa.tenantId === comanda.tenantId` | Sim | Manter validação em qualquer nova rota de mesa |
| QR antigo de comanda continuar funcionando | Baixa | UUID de comanda é permanente; se a comanda for fechada, o público ainda consegue ler dados históricos básicos | `GET /comandas/:id/public` não filtra status | Avaliar se comandas fechadas/pagas devem continuar acessíveis publicamente |
| Inconsistência documental | **Alta** | Help, tour e landing page afirmam que há QR de mesa, mas a feature não existe | N/A | Corrigir documentação/help ou implementar feature antes do RC1 |

---

## 9. Classificação Final

| Modelo | Existe? | Completo? | E2E? | Gap | Prioridade |
|---|---|---|---|---|---|
| **A — QR de Comanda** | Sim | Sim | Sim | Geração/scan do QR é frontend-only; endpoints testados | Baixa |
| **B — Garçom na Mesa** | Sim | Sim | Sim (API) | UX de abertura sem pedido não é uma página dedicada; fluxo frontend não coberto por E2E | Média |
| **C — QR Fixo da Mesa** | **Não** | **Não** | **Não** | Rota pública, página de acesso, QR estático, decisão compartilhado/individual, inconsistência documental | **Alta** |

### Decisão sobre o QR de mesa

**Classificação:** `Não implementado, feature pós-RC1`.

**Racional:**
- Os modelos A (QR de comanda) e B (garçom na mesa) já cobrem a entrada de clientes para o funcionamento básico do pub.
- A base técnica para o Modelo C já existe (`POST /comandas` com `mesaId`), reduzindo o custo de implementação futuro.
- Implementar o Modelo C agora exigiria decisões de produto (comanda compartilhada vs individual) e mudanças em frontend, backend e testes, ampliando o escopo da RC1.
- **Ação obrigatória antes do RC1:** corrigir a documentação, help tour e landing page que afirmam a existência do QR de mesa, ou elevar a feature para obrigatória e replanejar a RC1.

---

## 10. Próximos Passos Recomendados

1. **Curto prazo (antes da RC1):**
   - Decidir se o QR de mesa será parte da RC1 ou pós-RC1.
   - Se for pós-RC1, atualizar textos de help, tour e landing page para não vender uma funcionalidade inexistente.

2. **Médio prazo (pós-RC1):**
   - Especificar o Modelo C: comanda compartilhada por mesa vs comanda individual em mesa compartilhada.
   - Criar rota pública `/mesas/:mesaId/acesso` (ou similar) que crie ou recupere comanda, com proteção anti-spoofing.
   - Adicionar página frontend de escolha para o cliente.
   - Criar E2E para o Modelo C.

3. **Melhorias no Modelo B (opcional):**
   - Criar uma página dedicada para garçom abrir comanda na mesa e cadastrar cliente sem obrigar itens, consolidando o fluxo B.

---

## 11. Notas Técnicas

- A identidade operacional dos endpoints de pedido foi refatorada na Sprint 3.7.2: `garcomId` não é mais enviado pelo frontend; o backend usa `@CurrentUser()`. Isso não altera os modelos de entrada do cliente, mas reforça que o Modelo B continua seguro após a refatoração.
- O Modelo A continua seguro porque usa capability URL por UUID (`GET /comandas/:id/public`) e o `publicAccessToken` protege o WebSocket.
- Nenhum arquivo de código foi alterado nesta sprint.
