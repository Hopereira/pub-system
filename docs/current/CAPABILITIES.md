# Capabilities do Pub System

**Versão:** 1.0  
**Data:** 2026-06-19  
**Status:** Documento oficial — fonte de verdade de permissões por capability  
**Fonte:** Auditoria direta dos controllers em `backend/src/**/*.controller.ts`  
**Sprint:** 2.0 — Auditoria Completa de Capabilities

> ⚠️ **Regra de ouro:** O código é a fonte de verdade. Este documento é um espelho auditado do código em 2026-06-19.  
> Divergências entre este documento e o código devem ser corrigidas **no código**.

---

## 1. Introdução

### Role ≠ Capability

Uma **Role** (cargo) é um agrupamento de identidade: `ADMIN`, `GERENTE`, `CAIXA`, `GARCOM`, `COZINHEIRO`, `BARTENDER`, `SUPER_ADMIN`.

Uma **Capability** é uma ação atômica que o sistema pode executar:

```
produto.create   → POST /produtos
produto.view     → GET /produtos, GET /produtos/:id
produto.update   → PATCH /produtos/:id
produto.delete   → DELETE /produtos/:id
```

Roles são **conjuntos de capabilities**. O mesmo endpoint pode ser autorizado para múltiplas roles.

### Guards presentes no sistema

| Guard | Efeito |
|---|---|
| `JwtAuthGuard` | Requer JWT válido — qualquer funcionário autenticado |
| `RolesGuard` + `@Roles(...)` | Restringe a cargo(s) específico(s) |
| `FeatureGuard` + `@RequireFeature(...)` | Restringe ao plano com a feature habilitada |
| `EmployeeSessionGuard` | Verifica turno ativo para cargos operacionais |
| `@Public()` | Desativa todos os guards — rota pública sem autenticação |
| `@SkipTenantGuard()` | Pula validação de tenant (usado em rotas públicas) |

### Convenção de notação neste documento

- **✅** = tem acesso  
- **❌** = não tem acesso (403 se autenticado, 401 se não autenticado)  
- **🔓** = rota pública (sem autenticação)  
- **⚠️** = acesso via `JwtAuthGuard` sem `@Roles` — qualquer funcionário autenticado  
- **🔒PRO** = requer plano PRO (FeatureGuard)  
- **SUPER_ADMIN** tem bypass irrestrito via `RolesGuard` (ver `roles.guard.ts:12`)

---

## 2. Matriz Completa de Capabilities

> Colunas: `SA` = SUPER_ADMIN, `AD` = ADMIN, `GE` = GERENTE, `CA` = CAIXA, `GA` = GARCOM, `CO` = COZINHEIRO/COZINHA, `BA` = BARTENDER

### 2.1 Domínio: Produto (`/produtos`)

| Capability | Endpoint | SA | AD | GE | CA | GA | CO | BA |
|---|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `produto.view` | `GET /produtos` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `produto.view` | `GET /produtos/:id` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `produto.view_public` | `GET /produtos/publicos/cardapio` | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 |
| `produto.create` | `POST /produtos` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `produto.update` | `PATCH /produtos/:id` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `produto.delete` | `DELETE /produtos/:id` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |

> `GET /produtos` usa apenas `JwtAuthGuard` (sem `@Roles`) — qualquer funcionário autenticado.  
> `GET /produtos/:id` usa `JwtAuthGuard` + `RolesGuard` mas sem `@Roles` decorator especificado — qualquer autenticado passa.

### 2.2 Domínio: Mesa (`/mesas`)

| Capability | Endpoint | SA | AD | GE | CA | GA | CO | BA |
|---|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `mesa.view_public` | `GET /mesas/publicas/livres` | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 |
| `mesa.view` | `GET /mesas` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `mesa.view` | `GET /mesas/:id` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `mesa.view_by_ambiente` | `GET /mesas/ambiente/:ambienteId` | ✅ | ✅ | ✅ | ❌ | ✅ | ❌ | ❌ |
| `mesa.view_map` | `GET /mesas/mapa/visualizar` | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ |
| `mesa.create` | `POST /mesas` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `mesa.update` | `PATCH /mesas/:id` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `mesa.delete` | `DELETE /mesas/:id` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `mesa.update_position` | `PUT /mesas/:id/posicao` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `mesa.update_positions_batch` | `PUT /mesas/posicoes/batch` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |

> `GET /mesas` e `GET /mesas/:id` usam guard de nível de controller sem `@Roles` por rota — todos autenticados passam pelo `JwtAuthGuard + RolesGuard` do controller mas o `SUPER_ADMIN` bypass é automático.

### 2.3 Domínio: Pedido (`/pedidos`)

| Capability | Endpoint | SA | AD | GE | CA | GA | CO | BA |
|---|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `pedido.create` | `POST /pedidos` | ✅ | ✅ | ✅ | ❌ | ✅ | ❌ | ❌ |
| `pedido.create_garcom` | `POST /pedidos/garcom` | ✅ | ✅ | ✅ | ❌ | ✅ | ❌ | ❌ |
| `pedido.create_public` | `POST /pedidos/cliente` | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 |
| `pedido.view` | `GET /pedidos` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `pedido.view` | `GET /pedidos/:id` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `pedido.view_prontos` | `GET /pedidos/prontos` | ✅ | ✅ | ✅ | ❌ | ✅ | ✅ | ✅ |
| `pedido.update` | `PATCH /pedidos/:id` | ✅ | ✅ | ✅ | ❌ | ✅ | ✅ | ✅ |
| `pedido.delete` | `DELETE /pedidos/:id` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `pedido.item.update_status` | `PATCH /pedidos/item/:id/status` | ✅ | ✅ | ✅ | ❌ | ✅ | ✅ | ✅ |
| `pedido.item.retirar` | `PATCH /pedidos/item/:id/retirar` | ✅ | ✅ | ❌ | ❌ | ✅ | ❌ | ❌ |
| `pedido.item.deixar_ambiente` | `PATCH /pedidos/item/:id/deixar-no-ambiente` | ✅ | ✅ | ❌ | ❌ | ✅ | ❌ | ❌ |
| `pedido.item.marcar_entregue` | `PATCH /pedidos/item/:id/marcar-entregue` | ✅ | ✅ | ❌ | ❌ | ✅ | ❌ | ❌ |

### 2.4 Domínio: Comanda (`/comandas`)

| Capability | Endpoint | SA | AD | GE | CA | GA | CO | BA |
|---|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `comanda.create_public` | `POST /comandas` | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 |
| `comanda.view` | `GET /comandas` | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ |
| `comanda.view` | `GET /comandas/:id` | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ |
| `comanda.view_public` | `GET /comandas/:id/public` | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 |
| `comanda.view_public` | `GET /comandas/recuperar` | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 |
| `comanda.view_public` | `GET /comandas/:id/agregados` | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 |
| `comanda.search` | `GET /comandas/search` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `comanda.view_by_mesa` | `GET /comandas/mesa/:mesaId/aberta` | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ |
| `comanda.view_by_ponto` | `GET /comandas/ponto-entrega/:id` | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ |
| `comanda.update` | `PATCH /comandas/:id` | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ |
| `comanda.update_local_public` | `PATCH /comandas/:id/local` | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 |
| `comanda.update_ponto_public` | `PATCH /comandas/:id/ponto-entrega` | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 |
| `comanda.close` | `PATCH /comandas/:id/fechar` | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| `comanda.delete` | `DELETE /comandas/:id` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |

### 2.5 Domínio: Caixa (`/caixa`)

| Capability | Endpoint | SA | AD | GE | CA | GA | CO | BA |
|---|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `caixa.open` | `POST /caixa/abertura` | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| `caixa.close` | `POST /caixa/fechamento` | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| `caixa.sangria` | `POST /caixa/sangria` | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| `caixa.venda` | `POST /caixa/venda` | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| `caixa.suprimento` | `POST /caixa/suprimento` | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| `caixa.view_aberto` | `GET /caixa/aberto` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `caixa.view_todos_abertos` | `GET /caixa/aberto/todos` | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| `caixa.view_historico` | `GET /caixa/historico` | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| `caixa.view_resumo` | `GET /caixa/:id/resumo` | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| `caixa.view_movimentacoes` | `GET /caixa/:id/movimentacoes` | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| `caixa.view_sangrias` | `GET /caixa/:id/sangrias` | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| `caixa.relatorio_vendas` | `GET /caixa/relatorio/vendas-por-caixa` | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| `caixa.auditoria` | `GET /caixa/auditoria/vendas-dashboard` | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| `caixa.analytics_resumo` | `GET /caixa/analytics/resumo` | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |

> `GET /caixa/aberto/todos`, `GET /caixa/historico`, `GET /caixa/:id/resumo`, `GET /caixa/:id/movimentacoes`, `GET /caixa/:id/sangrias` herdam `@Roles(ADMIN, GERENTE, CAIXA)` do nível do controller, sem sobrescrita.

### 2.6 Domínio: Analytics (`/analytics`) 🔒PRO

| Capability | Endpoint | SA | AD | GE | CA | GA | CO | BA |
|---|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `analytics.garcons_performance` | `GET /analytics/garcons/performance` | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| `analytics.ambientes_performance` | `GET /analytics/ambientes/performance` | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| `analytics.produtos_mais_vendidos` | `GET /analytics/produtos/mais-vendidos` | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| `analytics.garcons_ranking` | `GET /analytics/garcons/ranking` | ✅ | ✅ | ✅ | ❌ | ✅ | ❌ | ❌ |
| `analytics.garcons_estatisticas` | `GET /analytics/garcons/:id/estatisticas` | ✅ | ✅ | ✅ | ❌ | ✅ | ❌ | ❌ |
| `analytics.pedidos_relatorio` | `GET /analytics/pedidos/relatorio-geral` | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| `analytics.pedidos_tempos` | `GET /analytics/pedidos/tempos` | ✅ | ✅ | ❌ | ❌ | ✅ | ❌ | ❌ |

> **Contrato ratificado pelo proprietário e implementado nesta unidade:** GERENTE pode consultar o relatório consolidado em modo somente leitura, limitado ao próprio tenant e à feature `analytics` do plano. `analytics.pedidos_tempos` continua com `ADMIN/GARCOM`; a nova permissão não amplia essa rota.
> O `AnalyticsController` é um controller diferente de `PedidoAnalyticsController`. São dois controllers distintos sob o mesmo prefixo `/analytics`.

### 2.7 Domínio: Funcionário (`/funcionarios`)

| Capability | Endpoint | SA | AD | GE | CA | GA | CO | BA |
|---|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `funcionario.check_first_access` | `GET /funcionarios/check-first-access` | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 |
| `funcionario.registro_publico` | `POST /funcionarios/registro` | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 |
| `funcionario.view_all` | `GET /funcionarios` | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| `funcionario.view_self` | `GET /funcionarios/meu-perfil` | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ |
| `funcionario.view_one` | `GET /funcionarios/:id` | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| `funcionario.create` | `POST /funcionarios` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `funcionario.update` | `PATCH /funcionarios/:id` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `funcionario.update_self` | `PATCH /funcionarios/meu-perfil` | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ |
| `funcionario.update_senha` | `PATCH /funcionarios/alterar-senha` | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ |
| `funcionario.upload_foto_self` | `PATCH /funcionarios/upload-foto` | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ |
| `funcionario.upload_foto_admin` | `PATCH /funcionarios/:id/upload-foto` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `funcionario.delete` | `DELETE /funcionarios/:id` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |

### 2.8 Domínio: Turno (`/turnos`) 🔒PRO

| Capability | Endpoint | SA | AD | GE | CA | GA | CO | BA |
|---|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `turno.checkin` | `POST /turnos/check-in` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `turno.checkout` | `POST /turnos/check-out` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `turno.view_ativos` | `GET /turnos/ativos` | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ |
| `turno.view_funcionario` | `GET /turnos/funcionario/:id` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `turno.view_estatisticas` | `GET /turnos/funcionario/:id/estatisticas` | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ |
| `turno.view_ativo` | `GET /turnos/funcionario/:id/ativo` | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ |
| `turno.view_meu_status` | `GET /turnos/me/status` | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ |

### 2.9 Domínio: Ambiente (`/ambientes`)

| Capability | Endpoint | SA | AD | GE | CA | GA | CO | BA |
|---|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `ambiente.view` | `GET /ambientes` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `ambiente.view` | `GET /ambientes/:id` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `ambiente.create` | `POST /ambientes` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `ambiente.update` | `PUT /ambientes/:id` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `ambiente.delete` | `DELETE /ambientes/:id` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |

> ✅ **Corrigido na Sprint 2.2** — `GERENTE` adicionado a `GET /ambientes` e `GET /ambientes/:id`.

### 2.10 Domínio: Cliente (`/clientes`)

| Capability | Endpoint | SA | AD | GE | CA | GA | CO | BA |
|---|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `cliente.create_public` | `POST /clientes` | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 |
| `cliente.create_rapido_public` | `POST /clientes/rapido` | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 |
| `cliente.view_all` | `GET /clientes` | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| `cliente.view_by_cpf_public` | `GET /clientes/by-cpf` | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 |
| `cliente.search` | `GET /clientes/buscar` | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ | ❌ |
| `cliente.view_one` | `GET /clientes/:id` | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |

> O controller `cliente.controller.ts` tem dois `@Get()` no mesmo nível — um sem guards e um protegido. Na prática o segundo (`findAll` com `JwtAuthGuard`) é o que responde pois os decorators se aplicam na ordem da declaração.

### 2.11 Domínio: Empresa (`/empresa`)

| Capability | Endpoint | SA | AD | GE | CA | GA | CO | BA |
|---|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `empresa.create` | `POST /empresa` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `empresa.view` | `GET /empresa` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `empresa.view_slug` | `GET /empresa/slug` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `empresa.update_slug` | `PATCH /empresa/slug` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `empresa.update` | `PATCH /empresa/:id` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |

### 2.12 Domínio: Evento (`/eventos`)

| Capability | Endpoint | SA | AD | GE | CA | GA | CO | BA |
|---|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `evento.create` | `POST /eventos` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `evento.view` | `GET /eventos` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `evento.view` | `GET /eventos/:id` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `evento.view_public` | `GET /eventos/publicos` | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 |
| `evento.view_public` | `GET /eventos/publicos/:id` | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 |
| `evento.update` | `PATCH /eventos/:id` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `evento.upload_imagem` | `PATCH /eventos/:id/upload` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `evento.delete` | `DELETE /eventos/:id` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |

### 2.13 Domínio: Suporte (`/support`)

| Capability | Endpoint | SA | AD | GE | CA | GA | CO | BA |
|---|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `support.ticket.create` | `POST /support/tickets` | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ |
| `support.ticket.view_own` | `GET /support/tickets/my` | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ |
| `support.ticket.view_one` | `GET /support/tickets/:id` | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ |
| `support.ticket.comment` | `POST /support/tickets/:id/comments` | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ |
| `support.notification.view` | `GET /support/notifications` | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ |
| `support.notification.mark_read` | `PATCH /support/notifications/:id/read` | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ |
| `support.attachment.upload` | `POST /support/tickets/:id/attachments` | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ | ⚠️ |

> Todas as rotas de `SupportController` usam apenas `JwtAuthGuard` — qualquer funcionário autenticado tem acesso.

### 2.14 Domínio: Avaliação (`/avaliacoes`)

| Capability | Endpoint | SA | AD | GE | CA | GA | CO | BA |
|---|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `avaliacao.create_public` | `POST /avaliacoes` | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 |
| `avaliacao.view` | `GET /avaliacoes` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `avaliacao.view_estatisticas` | `GET /avaliacoes/estatisticas` | ✅ | ✅ | ❌ | ✅ | ❌ | ❌ | ❌ |
| `avaliacao.view_estatisticas_hoje` | `GET /avaliacoes/estatisticas/hoje` | ✅ | ✅ | ❌ | ✅ | ✅ | ✅ | ✅ |

### 2.15 Domínio: Medalha (`/medalhas`) 🔒PRO

| Capability | Endpoint | SA | AD | GE | CA | GA | CO | BA |
|---|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `medalha.view` | `GET /medalhas/garcom/:id` | ✅ | ✅ | ❌ | ❌ | ✅ | ❌ | ❌ |
| `medalha.view_progresso` | `GET /medalhas/garcom/:id/progresso` | ✅ | ✅ | ❌ | ❌ | ✅ | ❌ | ❌ |
| `medalha.verificar` | `GET /medalhas/garcom/:id/verificar` | ✅ | ✅ | ❌ | ❌ | ✅ | ❌ | ❌ |

### 2.16 Domínio: Ponto de Entrega (`/pontos-entrega`)

| Capability | Endpoint | SA | AD | GE | CA | GA | CO | BA |
|---|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `ponto_entrega.view_public` | `GET /pontos-entrega/publicos/ativos` | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 |
| `ponto_entrega.view` | `GET /pontos-entrega` | ✅ | ✅ | ❌ | ✅ | ✅ | ❌ | ❌ |
| `ponto_entrega.view_ativos` | `GET /pontos-entrega/ativos` | ✅ | ✅ | ❌ | ✅ | ✅ | ❌ | ❌ |
| `ponto_entrega.view_by_ambiente` | `GET /pontos-entrega/ambiente/:id` | ✅ | ✅ | ❌ | ❌ | ✅ | ❌ | ❌ |
| `ponto_entrega.view_one` | `GET /pontos-entrega/:id` | ✅ | ✅ | ❌ | ✅ | ✅ | ❌ | ❌ |
| `ponto_entrega.create` | `POST /pontos-entrega` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `ponto_entrega.update` | `PATCH /pontos-entrega/:id` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `ponto_entrega.toggle_ativo` | `PATCH /pontos-entrega/:id/toggle-ativo` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `ponto_entrega.delete` | `DELETE /pontos-entrega/:id` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `ponto_entrega.update_position` | `PUT /pontos-entrega/:id/posicao` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |

### 2.17 Domínio: Página de Evento (`/paginas-evento`)

| Capability | Endpoint | SA | AD | GE | CA | GA | CO | BA |
|---|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `pagina_evento.create` | `POST /paginas-evento` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `pagina_evento.view` | `GET /paginas-evento` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `pagina_evento.view` | `GET /paginas-evento/:id` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `pagina_evento.view_public` | `GET /paginas-evento/ativa/publica` | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 |
| `pagina_evento.view_public` | `GET /paginas-evento/:id/public` | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 | 🔓 |
| `pagina_evento.update` | `PATCH /paginas-evento/:id` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `pagina_evento.upload_media` | `PATCH /paginas-evento/:id/upload-media` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `pagina_evento.delete` | `DELETE /paginas-evento/:id` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |

### 2.18 Domínio: Auditoria (`/audit`)

> ✅ **Corrigido na Sprint 2.1** — `@Roles(ADMIN, GERENTE)` adicionado ao controller.

| Capability | Endpoint | SA | AD | GE | CA | GA | CO | BA |
|---|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `audit.view` | `GET /audit` | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| `audit.view_entity` | `GET /audit/entity/:name/:id` | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| `audit.view_user` | `GET /audit/user/:id` | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| `audit.report` | `GET /audit/report` | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| `audit.statistics` | `GET /audit/statistics` | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| `audit.failed_logins` | `GET /audit/failed-logins` | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |

### 2.19 Domínio: Configurações do Tenant (`/tenant/me`)

| Capability | Endpoint | SA | AD | GE | CA | GA | CO | BA |
|---|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| `tenant.export` | `GET /tenant/me/export` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `tenant.media_list` | `GET /tenant/me/media` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| `tenant.media_delete` | `DELETE /tenant/me/media/:id` | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |

---

## 3. Resumo por Role

### SUPER_ADMIN
Todas as capabilities — bypass automático no `RolesGuard`.

### ADMIN
Todas as capabilities tenant-scoped. Não acessa módulos de plataforma (`/super-admin/*`).

### GERENTE
| Tem acesso | Não tem acesso |
|---|---|
| pedido.* (exceto delete, retirar, deixar_ambiente, marcar_entregue) | produto.create / update / delete |
| comanda.* (exceto delete) | mesa.create / update / delete / update_position |
| caixa.* (exceto view_aberto) | ambiente.view / create / update / delete |
| analytics.garcons_performance | analytics.pedidos_relatorio |
| analytics.ambientes_performance | evento.* (todos) |
| analytics.produtos_mais_vendidos | pagina_evento.* |
| analytics.garcons_ranking | empresa.* |
| turno.checkin / checkout / view_ativos | ponto_entrega.* |
| funcionario.view_all / view_one | funcionario.create / update / delete |
| cliente.view_all / view_one / search | avaliacao.view / view_estatisticas |
| support.* (todos) | audit.* (risk — ver seção 4) |

### CAIXA
Caixa completo, comandas (sem delete), pedidos (só view), mesas (view + mapa), clientes (buscar), pontos entrega, avaliações estatísticas, turno checkin/out.

### GARCOM
Pedidos (criar, view, atualizar status, retirar, deixar, entregar), comandas (view, criar, search), mesas (view, ambiente, mapa), clientes (buscar), turno checkin/out, analytics ranking/tempos, medalhas.

### COZINHEIRO / COZINHA
Pedidos (view, update, item.status), ambientes (view), turno checkin/out, avaliação estatísticas hoje.

### BARTENDER
Idêntico a COZINHEIRO. Opera em ambiente de preparo diferente.

---

## 4. Divergências Encontradas

| # | Divergência | Tipo | Risco | Recomendação |
|---|---|---|---|---|
| D1 | ~~`GERENTE` ausente em `GET /ambientes` e `GET /ambientes/:id`~~ | ~~Backend ≠ Expectativa funcional~~ | ~~Médio~~ | ✅ **CORRIGIDO Sprint 2.2** — `GERENTE` adicionado. |
| D2 | ~~`AuditController` sem `@Roles` — qualquer autenticado lê logs de auditoria~~ | ~~Capability sem dono correto~~ | ~~Alto~~ | ✅ **CORRIGIDO Sprint 2.1** — `@Roles(ADMIN, GERENTE)` adicionado. |
| D3 | ~~`PedidoAnalyticsController.relatorio-geral` documentava GERENTE antes do endpoint permitir acesso~~ | ~~Código ≠ contrato ratificado~~ | ~~Médio~~ | ✅ Corrigido: proprietário ratificou leitura do GERENTE no próprio tenant; implementação preserva `RolesGuard`, `FeatureGuard`, `TenantGuard` e feature `analytics`. |
| D4 | `PedidoAnalyticsController.tempos` = `ADMIN, GARCOM` — GERENTE ausente | Inconsistência com outros analytics | Baixo | Avaliar se GERENTE deve ver tempos de pedidos. |
| D5 | `ClienteController` tem dois `@Get()` no mesmo handler sem distinção clara | Código duplicado | Baixo | Refatorar em Sprint de qualidade futura. |
| D6 | ~~`GET /caixa/aberto` exclui `GERENTE` (override inconsistente)~~ | ~~Backend inconsistente~~ | ~~Médio~~ | ✅ **CORRIGIDO Sprint 2.2** — `GERENTE` adicionado ao override. |

---

## 5. Cobertura de Testes por Capability

> Auditado na **Sprint 2.3** (2026-06-19). Fonte: inventário completo de 72 suítes / 1314 testes.  
> Legenda: **U** = unitário/controller spec · **I** = integração/service spec · **E2E-B** = E2E backend · **E2E-F** = E2E frontend Playwright

### Totais

| Categoria | Quantidade | % |
|---|---|---|
| **Forte** (U + E2E mínimo) | 4 | 2.7% |
| **Média** (U ou E2E parcial) | 41 | 27.7% |
| **Fraca** (stub / service indireto / smoke) | 28 | 18.9% |
| **Sem cobertura** | 75 | 50.7% |
| **Total** | 148 | 100% |

### Capabilities com Cobertura Forte ✅

| Capability | Arquivo(s) que cobrem |
|---|---|
| `produto.create` | `produto.controller.spec.ts` (roles) + `gerente-permissions.e2e-spec.ts` (403 GERENTE) |
| `caixa.open` | `caixa.service.spec.ts` + `caixa.e2e-spec.ts` + `fluxo-financeiro.e2e-spec.ts` |
| `caixa.close` | `caixa.service.spec.ts` + `caixa.e2e-spec.ts` + `fluxo-financeiro.e2e-spec.ts` |
| `caixa.view_aberto` | `caixa.controller.spec.ts` (roles Sprint 2.2) + `fluxo-financeiro.e2e-spec.ts` |

### Gaps Críticos sem Cobertura ❌

| Capability | Criticidade | Risco |
|---|---|---|
| `comanda.close` | Crítica | Sem E2E com token CAIXA real — `fluxo-financeiro` usa ADMIN em todos papéis |
| `pedido.item.update_status` | Crítica | Apenas service unit — sem E2E cozinha marcando pronto |
| `pedido.item.marcar_entregue` | Crítica | Apenas service unit |
| `turno.checkin` / `turno.checkout` | Crítica | Guard unit apenas — bug histórico de turno expirado causou incidente P0 |
| `pedido.create_public` | Crítica | Sem nenhum teste — jornada QR cliente |
| `comanda.create_public` | Crítica | Sem nenhum teste — jornada QR cliente |
| `empresa.*` | Alta | Sem cobertura alguma |
| `medalha.*` | Média | Sem cobertura alguma |
| `turno.view_*` | Média | Sem cobertura alguma |

### Controllers com Spec Stub (apenas `defined`) ⚠️

Os controllers abaixo têm spec existente mas cobrem apenas instanciação — sem teste de roles, payload ou delegação:

- `comanda.controller.spec.ts`
- `pedido.controller.spec.ts`
- `funcionario.controller.spec.ts`
- `cliente.controller.spec.ts`

### Plano de Cobertura Futuro

| Sprint | Foco | Capabilities alvo |
|---|---|---|
| **2.4** | Roles nos controllers stub | `comanda.*`, `pedido.*`, `funcionario.*` |
| **2.5** | E2E jornada operacional com tokens reais | GARCOM, COZINHEIRO, CAIXA com turnos |
| **2.6** | E2E jornada cliente QR público | `comanda.*_public`, `pedido.create_public` |
| **2.7** | Analytics e Empresa | `analytics.*`, `empresa.*` |

> Relatório completo: `docs/sessions/2026-06-19/RELATORIO_SPRINT_2_3_TEST_COVERAGE_CAPABILITIES.md`

---

## 6. Capabilities sem UI (endpoint sem tela)

| Capability | Observação |
|---|---|
| `audit.*` | Backend existe, não há página de auditoria no tenant frontend |
| `caixa.auditoria` (`GET /caixa/auditoria/vendas-dashboard`) | Endpoint existe, UI não identificada |
| `avaliacao.view` (`GET /avaliacoes`) | Endpoint existe, UI não identificada |
| `turno.view_estatisticas` | Endpoint existe, UI não identificada |
| `pedido-analytics.relatorio-geral` | Endpoint existe, UI não identificada no tenant |

---

## 7. Relação com Personas

| Persona | Capabilities principais |
|---|---|
| **SUPER_ADMIN** | Plataforma: tenants, planos, incidentes, runbooks, suporte global, auditoria global |
| **ADMIN** | Todas tenant: produto, mesa, ambiente, evento, empresa, funcionários, analytics |
| **GERENTE** | Operacional: pedidos, comandas, caixa, analytics avançado, turno, clientes, suporte |
| **CAIXA** | Financeiro: caixa, comandas (fechar), clientes, mesas (view), pedidos (view) |
| **GARCOM** | Atendimento: pedidos (criar, entregar), comandas, mesas, clientes (buscar), medalhas |
| **COZINHEIRO/COZINHA** | Preparo: pedidos (view, status), ambientes (view), turno |
| **BARTENDER** | Preparo bebidas: idêntico ao COZINHEIRO, ambiente diferente |

---

## 8. Changelog

| Data | Versão | Alteração |
|---|---|---|
| 2026-06-19 | 1.0 | Sprint 2.0 — primeira versão oficial baseada em auditoria completa dos controllers |
| 2026-06-19 | 1.1 | Sprint 2.1 — D2 corrigido: `AuditController` protegido com `@Roles(ADMIN, GERENTE)` |
| 2026-06-19 | 1.2 | Sprint 2.2 — D1 corrigido: `GERENTE` adicionado a `GET /ambientes` e `GET /ambientes/:id`. D6 corrigido: `GERENTE` adicionado a `GET /caixa/aberto`. |
| 2026-06-19 | 1.3 | Sprint 2.3 — Auditoria completa de cobertura. Seção 5 reescrita com inventário de 72 suítes/1314 testes. 4 capabilities Forte, 41 Média, 28 Fraca, 75 Sem cobertura. Plano de Sprints 2.4–2.7 definido. |

