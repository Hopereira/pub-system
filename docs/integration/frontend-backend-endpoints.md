# Matriz de Endpoints — Frontend ↔ Backend

> ⚠️ **Documento histórico/parcial.**  
> Mapeia endpoints até aproximadamente a Fase 6.  
> Fases 7–14 adicionaram novos controllers não listados aqui.  
> Use `docs/current/API.md` e o código em `backend/src/**/*.controller.ts` como referência real.

> **Gerado em:** 2026-05-09  
> **Fase:** 6 — Auditoria endpoint por endpoint  
> **Escopo:** Todos os serviços do frontend × todos os controllers do backend  
> **Regra:** Não alterar banco, migrations, regras de negócio ou rotas antigas.

---

## Índice

1. [Auth (BFF)](#1-auth-bff)
2. [Funcionários](#2-funcionários)
3. [Empresa](#3-empresa)
4. [Ambientes](#4-ambientes)
5. [Mesas e Mapa](#5-mesas-e-mapa)
6. [Produtos](#6-produtos)
7. [Comandas](#7-comandas)
8. [Pedidos](#8-pedidos)
9. [Caixa](#9-caixa)
10. [Turnos](#10-turnos)
11. [Clientes](#11-clientes)
12. [Eventos](#12-eventos)
13. [Páginas de Evento](#13-páginas-de-evento)
14. [Pontos de Entrega](#14-pontos-de-entrega)
15. [Analytics](#15-analytics)
16. [Medalhas / Ranking](#16-medalhas--ranking)
17. [Avaliações](#17-avaliações)
18. [Super Admin](#18-super-admin)
19. [Planos](#19-planos)
20. [Pagamentos](#20-pagamentos)
21. [LGPD / Privacidade](#21-lgpd--privacidade)
22. [Onboarding / Registro Público](#22-onboarding--registro-público)
23. [Endpoints Backend Sem Uso no Frontend](#23-endpoints-backend-sem-uso-no-frontend)
24. [Resumo de Divergências](#24-resumo-de-divergências)
25. [Correções Aplicadas](#25-correções-aplicadas)

---

## Legendas

| Status | Significado |
|--------|-------------|
| ✅ OK | Frontend e backend alinhados |
| ⚠️ RISCO | Ponto de atenção — não quebra mas merece revisão futura |
| ❌ DIVERGENTE | Divergência real (método, path, campo) |
| 🔵 AUSENTE-FRONT | Endpoint existe no backend, não chamado pelo frontend |
| 🟡 AUSENTE-BACK | Frontend chama, mas endpoint não encontrado no backend |

---

## 1. Auth (BFF)

**Frontend:** `authService.ts` + BFF routes (`app/api/auth/`)  
**Backend:** `auth.controller.ts` — `@Controller('auth')`

| Tela/Componente | Método | Endpoint Frontend | Controller Backend | Existe? | Auth | Tenant | Payload Enviado | DTO Esperado | Status | Correção |
|-----------------|--------|-------------------|--------------------|---------|------|--------|-----------------|--------------|--------|----------|
| Login | POST | `/api/auth/login` → BFF → `POST /auth/login` | `AuthController` | ✅ | Não | Slug via header | `{ email, senha }` | `LoginDto` | ✅ OK | — |
| Refresh Token | POST | `/api/auth/refresh` → BFF → `POST /auth/refresh` | `AuthController` | ✅ | Cookie httpOnly | Não | `{}` | — | ✅ OK | — |
| Logout | POST | `/api/auth/logout` → BFF → `POST /auth/logout` | `AuthController` | ✅ | JWT | Não | `{}` | — | ✅ OK | — |

---

## 2. Funcionários

**Frontend:** `funcionarioService.ts`, `firstAccessService.ts`  
**Backend:** `funcionario.controller.ts` — `@Controller('funcionarios')`

| Tela/Componente | Método | Endpoint Frontend | Controller Backend | Existe? | Auth | Tenant | Payload Enviado | DTO Esperado | Status | Correção |
|-----------------|--------|-------------------|--------------------|---------|------|--------|-----------------|--------------|--------|----------|
| Admin → Funcionários | GET | `/funcionarios` | `GET /funcionarios` | ✅ | JWT | Sim | — | — | ✅ OK | — |
| Admin → Criar Funcionário | POST | `/funcionarios` | `POST /funcionarios` | ✅ | JWT + ADMIN | Sim | `CreateFuncionarioDto` | `CreateFuncionarioDto` | ✅ OK | — |
| Admin → Editar Funcionário | PATCH | `/funcionarios/:id` | `PATCH /funcionarios/:id` | ✅ | JWT + ADMIN | Sim | `UpdateFuncionarioDto` | `UpdateFuncionarioDto` | ✅ OK | — |
| Admin → Remover Funcionário | DELETE | `/funcionarios/:id` | `DELETE /funcionarios/:id` | ✅ | JWT + ADMIN | Sim | — | — | ✅ OK | — |
| Perfil → Upload foto (próprio) | PATCH | `/funcionarios/upload-foto` | `PATCH /funcionarios/upload-foto` | ✅ | JWT | Sim | FormData (file) | MultipartFile | ✅ OK | — |
| Admin → Upload foto (admin) | PATCH | `/funcionarios/:id/upload-foto` | `PATCH /funcionarios/:id/upload-foto` | ✅ | JWT + ADMIN | Sim | FormData (file) | MultipartFile | ✅ OK | — |
| Primeiro acesso | GET | `/funcionarios/check-first-access` | `GET /funcionarios/check-first-access` | ✅ | Público | Não | — | — | ✅ OK | — |

**Endpoints backend sem uso no frontend (nesta fase):**
- `GET /funcionarios/meu-perfil` — 🔵 disponível mas não chamado via `funcionarioService.ts`
- `PATCH /funcionarios/meu-perfil` — 🔵 idem
- `PATCH /funcionarios/alterar-senha` — 🔵 idem
- `POST /funcionarios/registro` — 🔵 primeiro registro público

---

## 3. Empresa

**Frontend:** `empresaService.ts`  
**Backend:** `empresa.controller.ts` — `@Controller('empresa')`

| Tela/Componente | Método | Endpoint Frontend | Controller Backend | Existe? | Auth | Tenant | Payload Enviado | DTO Esperado | Status | Correção |
|-----------------|--------|-------------------|--------------------|---------|------|--------|-----------------|--------------|--------|----------|
| Admin → Empresa | GET | `/empresa` | `GET /empresa` | ✅ | JWT + ADMIN | Sim | — | — | ✅ OK | — |
| Admin → Criar Empresa | POST | `/empresa` | `POST /empresa` | ✅ | JWT + ADMIN | Sim | `CreateEmpresaDto` | `CreateEmpresaDto` | ✅ OK | — |
| Admin → Editar Empresa | PATCH | `/empresa/:id` | `PATCH /empresa/:id` | ✅ | JWT + ADMIN | Sim | `UpdateEmpresaDto` | `UpdateEmpresaDto` | ✅ OK | — |

---

## 4. Ambientes

**Frontend:** `ambienteService.ts`  
**Backend:** `ambiente.controller.ts` — `@Controller('ambientes')`

| Tela/Componente | Método | Endpoint Frontend | Controller Backend | Existe? | Auth | Tenant | Payload Enviado | DTO Esperado | Status | Correção |
|-----------------|--------|-------------------|--------------------|---------|------|--------|-----------------|--------------|--------|----------|
| Admin → Ambientes | GET | `/ambientes` | `GET /ambientes` | ✅ | JWT | Sim | — | — | ✅ OK | — |
| Admin → Ambiente por ID | GET | `/ambientes/:id` | `GET /ambientes/:id` | ✅ | JWT | Sim | — | — | ✅ OK | — |
| Admin → Criar Ambiente | POST | `/ambientes` | `POST /ambientes` | ✅ | JWT + ADMIN | Sim | `Partial<Ambiente>` | `CreateAmbienteDto` | ✅ OK | — |
| Admin → Editar Ambiente | **PUT** | `/ambientes/:id` | **`PUT /ambientes/:id`** | ✅ | JWT + ADMIN | Sim | `Partial<Ambiente>` | `UpdateAmbienteDto` | ✅ OK | Backend usa PUT (não PATCH) — alinhado |
| Admin → Remover Ambiente | DELETE | `/ambientes/:id` | `DELETE /ambientes/:id` | ✅ | JWT + ADMIN | Sim | — | — | ✅ OK | — |

> **Nota:** `ambienteService.ts` usa `PUT` (não `PATCH`) para update — correto, pois o backend define `@Put(':id')`. Consistência mantida.

---

## 5. Mesas e Mapa

**Frontend:** `mesaService.ts`, `mapaService.ts`  
**Backend:** `mesa.controller.ts` — `@Controller('mesas')`

| Tela/Componente | Método | Endpoint Frontend | Controller Backend | Existe? | Auth | Tenant | Payload Enviado | DTO Esperado | Status | Correção |
|-----------------|--------|-------------------|--------------------|---------|------|--------|-----------------|--------------|--------|----------|
| Admin → Mesas | GET | `/mesas` | `GET /mesas` | ✅ | JWT | Sim | — | — | ✅ OK | — |
| Cliente → Mesas Livres | GET | `/mesas/publicas/livres` | `GET /mesas/publicas/livres` | ✅ | Público | Não | — | — | ✅ OK | — |
| Operacional → Mesas Ambiente | GET | `/mesas/ambiente/:ambienteId` | `GET /mesas/ambiente/:ambienteId` | ✅ | JWT | Sim | — | — | ✅ OK | — |
| Admin → Criar Mesa | POST | `/mesas` | `POST /mesas` | ✅ | JWT + ADMIN/GERENTE | Sim | `CreateMesaDto` | `CreateMesaDto` | ✅ OK | — |
| Admin → Editar Mesa | PATCH | `/mesas/:id` | `PATCH /mesas/:id` | ✅ | JWT + ADMIN/GERENTE | Sim | `UpdateMesaDto` | `UpdateMesaDto` | ✅ OK | — |
| Admin → Remover Mesa | DELETE | `/mesas/:id` | `DELETE /mesas/:id` | ✅ | JWT + ADMIN | Sim | — | — | ✅ OK | — |
| Mapa → Visualizar | GET | `/mesas/mapa/visualizar?ambienteId=...` | `GET /mesas/mapa/visualizar` | ✅ | JWT | Sim | — | — | ✅ OK | — |
| Mapa → Mover Mesa | PUT | `/mesas/:id/posicao` | `PUT /mesas/:id/posicao` | ✅ | JWT + ADMIN | Sim | `AtualizarPosicaoDto` | `AtualizarPosicaoDto` | ✅ OK | — |
| Mapa → Mover Múltiplas | PUT | `/mesas/posicoes/batch` | `PUT /mesas/posicoes/batch` | ✅ | JWT + ADMIN | Sim | `{ mesas: [...] }` | BatchPosicaoDto | ✅ OK | — |
| Mapa → Mover Ponto | PUT | `/pontos-entrega/:id/posicao` | `PUT /pontos-entrega/:id/posicao` | ✅ | JWT + ADMIN | Sim | `AtualizarPosicaoDto` | `AtualizarPosicaoDto` | ✅ OK | — |

---

## 6. Produtos

**Frontend:** `produtoService.ts`  
**Backend:** `produto.controller.ts` — `@Controller('produtos')`

| Tela/Componente | Método | Endpoint Frontend | Controller Backend | Existe? | Auth | Tenant | Payload Enviado | DTO Esperado | Status | Correção |
|-----------------|--------|-------------------|--------------------|---------|------|--------|-----------------|--------------|--------|----------|
| Admin → Cardápio | GET | `/produtos?limit=100` | `GET /produtos` | ✅ | JWT | Sim | — | `PaginacaoDto` | ✅ OK | — |
| Cardápio Público | GET | `/produtos/publicos/cardapio?limit=100` | `GET /produtos/publicos/cardapio` | ✅ | Público | Não | — | `PaginacaoDto` | ✅ OK | — |
| Admin → Criar Produto | POST | `/produtos` (FormData) | `POST /produtos` | ✅ | JWT + ADMIN/GERENTE | Sim | `FormData` | `CreateProdutoDto` | ✅ OK | — |
| Admin → Editar Produto | PATCH | `/produtos/:id` (FormData) | `PATCH /produtos/:id` | ✅ | JWT + ADMIN/GERENTE | Sim | `FormData` | `UpdateProdutoDto` | ✅ OK | — |
| Admin → Remover Produto | DELETE | `/produtos/:id` | `DELETE /produtos/:id` | ✅ | JWT + ADMIN | Sim | — | — | ✅ OK | — |

> **Nota:** `produtoService.ts` trata resposta paginada `{ data: [...] }` E array direto — backend correto retorna paginado.

---

## 7. Comandas

**Frontend:** `comandaService.ts`  
**Backend:** `comanda.controller.ts` — `@Controller('comandas')`

| Tela/Componente | Método | Endpoint Frontend | Controller Backend | Existe? | Auth | Tenant | Payload Enviado | DTO Esperado | Status | Correção |
|-----------------|--------|-------------------|--------------------|---------|------|--------|-----------------|--------------|--------|----------|
| Caixa → Listar Todas | GET | `/comandas` | `GET /comandas` | ✅ | JWT | Sim | — | `PaginacaoDto` | ✅ OK | — |
| Caixa → Buscar Abertas | GET | `/comandas/search` (sem term) | `GET /comandas/search` | ✅ | JWT | Sim | `?term=` (vazio) | `{ term? }` | ✅ OK | Backend aceita term vazio → retorna todas abertas |
| Caixa → Buscar por Termo | GET | `/comandas/search?term=...` | `GET /comandas/search` | ✅ | JWT | Sim | `?term=string` | `{ term }` | ✅ OK | — |
| Garçom → Abrir Comanda (auth) | POST | `/comandas` | `POST /comandas` | ✅ | JWT | Sim | `CreateComandaDto` | `CreateComandaDto` | ✅ OK | — |
| Cliente → Abrir Comanda (público) | POST | `/comandas` | `POST /comandas` | ✅ | Público | Não | `CreateComandaDto` | `CreateComandaDto` | ✅ OK | Rota pública ativa |
| Operacional → Comanda por ID | GET | `/comandas/:id` | `GET /comandas/:id` | ✅ | JWT | Sim | — | — | ✅ OK | — |
| Mesas → Comanda Aberta da Mesa | GET | `/comandas/mesa/:mesaId/aberta` | `GET /comandas/mesa/:mesaId/aberta` | ✅ | JWT | Sim | — | — | ✅ OK | — |
| Caixa → Fechar Comanda | PATCH | `/comandas/:id/fechar` | `PATCH /comandas/:id/fechar` | ✅ | JWT + CAIXA | Sim | `FecharComandaDto` | `FecharComandaDto` | ✅ OK | — |
| Cliente → Ver Comanda (QR) | GET | `/comandas/:id/public` | `GET /comandas/:id/public` | ✅ | Público | Não | — | — | ✅ OK | — |
| Cliente → Mudar Local | PATCH | `/comandas/:id/local` | `PATCH /comandas/:id/local` | ✅ | Público | Não | `{ mesaId?, pontoEntregaId? }` | `UpdateLocalDto` | ✅ OK | — |
| Pontos → Mudar Ponto Comanda | PATCH | `/comandas/:id/ponto-entrega` | `PATCH /comandas/:id/ponto-entrega` | ✅ | Público | Não | `UpdatePontoComandaDto` | `UpdatePontoComandaDto` | ✅ OK | — |
| Pontos → Comandas por Ponto | GET | `/comandas/ponto-entrega/:pontoEntregaId` | `GET /comandas/ponto-entrega/:pontoEntregaId` | ✅ | JWT | Sim | — | — | ✅ OK | Endpoint dedicado criado em 2026-05-09 (Fase 6A). Frontend atualizado. Filtro backend por tenant via `BaseTenantRepository`. |

---

## 8. Pedidos

**Frontend:** `pedidoService.ts`  
**Backend:** `pedido.controller.ts` — `@Controller('pedidos')`

| Tela/Componente | Método | Endpoint Frontend | Controller Backend | Existe? | Auth | Tenant | Payload Enviado | DTO Esperado | Status | Correção |
|-----------------|--------|-------------------|--------------------|---------|------|--------|-----------------|--------------|--------|----------|
| Operacional → Criar Pedido | POST | `/pedidos` | `POST /pedidos` | ✅ | JWT + GARCOM | Sim | `AddItemPedidoDto` | `CreatePedidoDto` | ✅ OK | — |
| Cliente → Criar Pedido | POST | `/pedidos/cliente` | `POST /pedidos/cliente` | ✅ | Público | Não | `CreatePedidoDto` | `CreatePedidoDto` | ✅ OK | — |
| Garçom → Criar Pedido | POST | `/pedidos/garcom` | `POST /pedidos/garcom` | ✅ | JWT + GARCOM | Sim | `{ clienteId, garcomId, mesaId?, itens }` | `CreatePedidoGarcomDto` | ✅ OK | — |
| Cozinha → Listar Pedidos | GET | `/pedidos?ambienteId=&status=&comandaId=` | `GET /pedidos` | ✅ | JWT | Sim | query params | — | ✅ OK | — |
| Garçom → Pedidos Prontos | GET | `/pedidos/prontos?ambienteId=` | `GET /pedidos/prontos` | ✅ | JWT | Sim | `?ambienteId` | — | ✅ OK | — |
| Cozinha → Atualizar Status Item | PATCH | `/pedidos/item/:itemPedidoId/status` | `PATCH /pedidos/item/:itemPedidoId/status` | ✅ | JWT + COZINHEIRO | Sim | `UpdateItemPedidoStatusDto` | `UpdateItemPedidoStatusDto` | ✅ OK | — |
| Garçom → Retirar Item | PATCH | `/pedidos/item/:itemPedidoId/retirar` | `PATCH /pedidos/item/:id/retirar` | ✅ | JWT + GARCOM | Sim | `{ garcomId }` | `RetirarItemDto` | ✅ OK | — |
| Garçom → Deixar no Ambiente | PATCH | `/pedidos/item/:itemPedidoId/deixar-no-ambiente` | `PATCH /pedidos/item/:id/deixar-no-ambiente` | ✅ | JWT + GARCOM | Sim | `DeixarNoAmbienteDto` | `DeixarNoAmbienteDto` | ✅ OK | — |
| Garçom → Marcar Entregue | PATCH | `/pedidos/item/:itemPedidoId/marcar-entregue` | `PATCH /pedidos/item/:id/marcar-entregue` | ✅ | JWT + GARCOM | Sim | `{ garcomId }` | — | ✅ OK | — |

---

## 9. Caixa

**Frontend:** `caixaService.ts`  
**Backend:** `caixa.controller.ts` — `@Controller('caixa')`

| Tela/Componente | Método | Endpoint Frontend | Controller Backend | Existe? | Auth | Tenant | Payload Enviado | DTO Esperado | Status | Correção |
|-----------------|--------|-------------------|--------------------|---------|------|--------|-----------------|--------------|--------|----------|
| Caixa → Abrir | POST | `/caixa/abertura` | `POST /caixa/abertura` | ✅ | JWT + CAIXA | Sim | `{ turnoFuncionarioId, valorInicial, observacao? }` | `AbrirCaixaDto` | ✅ OK | — |
| Caixa → Fechar | POST | `/caixa/fechamento` | `POST /caixa/fechamento` | ✅ | JWT + CAIXA | Sim | `{ aberturaCaixaId, valorInformado*, forcarFechamento? }` | `FecharCaixaDto` | ✅ OK | — |
| Caixa → Sangria | POST | `/caixa/sangria` | `POST /caixa/sangria` | ✅ | JWT + CAIXA | Sim | `{ aberturaCaixaId, valor, motivo, ... }` | `SangriaDto` | ✅ OK | — |
| Caixa → Suprimento | POST | `/caixa/suprimento` | `POST /caixa/suprimento` | ✅ | JWT + CAIXA | Sim | `{ aberturaCaixaId, valor, motivo, ... }` | `SuprimentoDto` | ✅ OK | — |
| Caixa → Registrar Venda | POST | `/caixa/venda` | `POST /caixa/venda` | ✅ | JWT + CAIXA | Sim | `{ aberturaCaixaId, valor, formaPagamento, comandaId, ... }` | `VendaDto` | ✅ OK | — |
| Caixa → Buscar Aberto | GET | `/caixa/aberto?turnoId=` | `GET /caixa/aberto` | ✅ | JWT | Sim | `?turnoId` | — | ✅ OK | — |
| Caixa → Aberto por Funcionário | GET | `/caixa/aberto?funcionarioId=` | `GET /caixa/aberto` | ✅ | JWT | Sim | `?funcionarioId` | — | ✅ OK | — |
| Admin → Todos Abertos | GET | `/caixa/aberto/todos` | `GET /caixa/aberto/todos` | ✅ | JWT + ADMIN | Sim | — | — | ✅ OK | — |
| Caixa → Resumo | GET | `/caixa/:aberturaCaixaId/resumo` | `GET /caixa/:aberturaCaixaId/resumo` | ✅ | JWT + CAIXA | Sim | — | — | ✅ OK | — |
| Caixa → Movimentações | GET | `/caixa/:aberturaCaixaId/movimentacoes` | `GET /caixa/:aberturaCaixaId/movimentacoes` | ✅ | JWT + CAIXA | Sim | — | — | ✅ OK | — |
| Caixa → Sangrias | GET | `/caixa/:aberturaCaixaId/sangrias` | `GET /caixa/:aberturaCaixaId/sangrias` | ✅ | JWT + CAIXA | Sim | — | — | ✅ OK | — |
| Admin → Histórico | GET | `/caixa/historico` | `GET /caixa/historico` | ✅ | JWT + ADMIN | Sim | `?funcionarioId&dataInicio&dataFim` | — | ✅ OK | — |
| Admin → Relatório Vendas | GET | `/caixa/relatorio/vendas-por-caixa` | `GET /caixa/relatorio/vendas-por-caixa` | ✅ | JWT + ADMIN/CAIXA | Sim | `?periodo&dataInicio&dataFim&funcionarioId` | — | ✅ OK | — |

---

## 10. Turnos

**Frontend:** `turnoService.ts`  
**Backend:** `turno.controller.ts` — `@Controller('turnos')`

| Tela/Componente | Método | Endpoint Frontend | Controller Backend | Existe? | Auth | Tenant | Payload Enviado | DTO Esperado | Status | Correção |
|-----------------|--------|-------------------|--------------------|---------|------|--------|-----------------|--------------|--------|----------|
| Operacional → Check-in | POST | `/turnos/check-in` | `POST /turnos/check-in` | ✅ | JWT | Sim | `CheckInDto` | `CheckInDto` | ✅ OK | — |
| Operacional → Check-out | POST | `/turnos/check-out` | `POST /turnos/check-out` | ✅ | JWT | Sim | `CheckOutDto` | `CheckOutDto` | ✅ OK | — |
| Admin → Funcionários Ativos | GET | `/turnos/ativos` | `GET /turnos/ativos` | ✅ | JWT + ADMIN | Sim | — | — | ✅ OK | — |
| Admin → Turnos Funcionário | GET | `/turnos/funcionario/:id` | `GET /turnos/funcionario/:id` | ✅ | JWT | Sim | `?dataInicio&dataFim` | — | ✅ OK | — |
| Admin → Estatísticas Funcionário | GET | `/turnos/funcionario/:id/estatisticas` | `GET /turnos/funcionario/:id/estatisticas` | ✅ | JWT | Sim | `?dataInicio&dataFim` | — | ✅ OK | — |
| Caixa → Turno Ativo | GET | `/turnos/funcionario/:id/ativo` | `GET /turnos/funcionario/:id/ativo` | ✅ | JWT | Sim | — | — | ✅ OK | — |

---

## 11. Clientes

**Frontend:** `clienteService.ts`  
**Backend:** `cliente.controller.ts` — `@Controller('clientes')`

| Tela/Componente | Método | Endpoint Frontend | Controller Backend | Existe? | Auth | Tenant | Payload Enviado | DTO Esperado | Status | Correção |
|-----------------|--------|-------------------|--------------------|---------|------|--------|-----------------|--------------|--------|----------|
| Cliente → Criar | POST | `/clientes` | `POST /clientes` | ✅ | Público | Não | `CreateClienteDto` | `CreateClienteDto` | ✅ OK | — |
| Garçom → Criar Rápido | POST | `/clientes/rapido` | `POST /clientes/rapido` | ✅ | Público | Não | `{ nome, cpf?, telefone?, ambienteId?, pontoEntregaId? }` | `CreateClienteRapidoDto` | ✅ OK | — |
| Cliente → Buscar por CPF | GET | `/clientes/by-cpf?cpf=` | `GET /clientes/by-cpf` | ✅ | Público | Não | `?cpf` | — | ✅ OK | — |
| Admin → Listar Clientes | GET | `/clientes` | `GET /clientes` | ✅ | JWT + ADMIN | Sim | — | — | ✅ OK | — |
| Caixa → Buscar Clientes | GET | `/clientes/buscar?q=` | `GET /clientes/buscar` | ✅ | JWT | Sim | `?q=termo` | — | ✅ OK | — |

---

## 12. Eventos

**Frontend:** `eventoService.ts`  
**Backend:** `evento.controller.ts` — `@Controller('eventos')`

| Tela/Componente | Método | Endpoint Frontend | Controller Backend | Existe? | Auth | Tenant | Payload Enviado | DTO Esperado | Status | Correção |
|-----------------|--------|-------------------|--------------------|---------|------|--------|-----------------|--------------|--------|----------|
| Admin → Listar Eventos | GET | `/eventos` | `GET /eventos` | ✅ | JWT + ADMIN | Sim | — | — | ✅ OK | — |
| Público → Eventos Ativos | GET | `/eventos/publicos` | `GET /eventos/publicos` | ✅ | Público | Não | — | — | ✅ OK | — |
| Público → Evento por ID | GET | `/eventos/publicos/:id` | `GET /eventos/publicos/:id` | ✅ | Público | Não | — | — | ✅ OK | — |
| Admin → Evento por ID | GET | `/eventos/:id` | `GET /eventos/:id` | ✅ | JWT + ADMIN | Sim | — | — | ✅ OK | — |
| Admin → Criar Evento | POST | `/eventos` | `POST /eventos` | ✅ | JWT + ADMIN | Sim | `{ titulo, descricao, dataEvento, valor, paginaEventoId? }` | `CreateEventoDto` | ✅ OK | — |
| Admin → Editar Evento | PATCH | `/eventos/:id` | `PATCH /eventos/:id` | ✅ | JWT + ADMIN | Sim | `Partial<UpdateEventoDto>` | `UpdateEventoDto` | ✅ OK | — |
| Admin → Upload Imagem | PATCH | `/eventos/:id/upload` | `PATCH /eventos/:id/upload` | ✅ | JWT + ADMIN | Sim | FormData (file) | MultipartFile | ✅ OK | — |
| Admin → Remover Evento | DELETE | `/eventos/:id` | `DELETE /eventos/:id` | ✅ | JWT + ADMIN | Sim | — | — | ✅ OK | — |

---

## 13. Páginas de Evento

**Frontend:** `paginaEventoService.ts`  
**Backend:** `pagina-evento.controller.ts` — `@Controller('paginas-evento')`

| Tela/Componente | Método | Endpoint Frontend | Controller Backend | Existe? | Auth | Tenant | Payload Enviado | DTO Esperado | Status | Correção |
|-----------------|--------|-------------------|--------------------|---------|------|--------|-----------------|--------------|--------|----------|
| Admin → Listar Páginas | GET | `/paginas-evento` | `GET /paginas-evento` | ✅ | JWT + ADMIN | Sim | — | — | ✅ OK | — |
| Admin → Criar Página | POST | `/paginas-evento` | `POST /paginas-evento` | ✅ | JWT + ADMIN | Sim | `CreatePaginaEventoDto` | `CreatePaginaEventoDto` | ✅ OK | — |
| Admin → Editar Página | PATCH | `/paginas-evento/:id` | `PATCH /paginas-evento/:id` | ✅ | JWT + ADMIN | Sim | `UpdatePaginaEventoDto` | `UpdatePaginaEventoDto` | ✅ OK | — |
| Admin → Upload Mídia | PATCH | `/paginas-evento/:id/upload-media` | `PATCH /paginas-evento/:id/upload-media` | ✅ | JWT + ADMIN | Sim | FormData (file) | MultipartFile | ✅ OK | — |
| Admin → Remover Página | DELETE | `/paginas-evento/:id` | `DELETE /paginas-evento/:id` | ✅ | JWT + ADMIN | Sim | — | — | ✅ OK | — |
| Landing → Página Ativa | GET | `/paginas-evento/ativa/publica` | `GET /paginas-evento/ativa/publica` | ✅ | Público | Não | — | — | ✅ OK | — |
| Landing → Página por ID | GET | `/paginas-evento/:id/public` | `GET /paginas-evento/:id/public` | ✅ | Público | Não | — | — | ✅ OK | — |

---

## 14. Pontos de Entrega

**Frontend:** `pontoEntregaService.ts`  
**Backend:** `ponto-entrega.controller.ts` — `@Controller('pontos-entrega')`

| Tela/Componente | Método | Endpoint Frontend | Controller Backend | Existe? | Auth | Tenant | Payload Enviado | DTO Esperado | Status | Correção |
|-----------------|--------|-------------------|--------------------|---------|------|--------|-----------------|--------------|--------|----------|
| Cliente → Listar Ativos | GET | `/pontos-entrega/publicos/ativos` | `GET /pontos-entrega/publicos/ativos` | ✅ | Público | Não | — | — | ✅ OK | — |
| Admin → Listar Todos | GET | `/pontos-entrega` | `GET /pontos-entrega` | ✅ | JWT | Sim | — | — | ✅ OK | — |
| Admin → Listar Ativos | GET | `/pontos-entrega/ativos` | `GET /pontos-entrega/ativos` | ✅ | JWT | Sim | — | — | ✅ OK | — |
| Mapa → Por Ambiente | GET | `/pontos-entrega/ambiente/:ambienteId` | `GET /pontos-entrega/ambiente/:ambienteId` | ✅ | JWT | Sim | — | — | ✅ OK | — |
| Admin → Ponto por ID | GET | `/pontos-entrega/:id` | `GET /pontos-entrega/:id` | ✅ | JWT | Sim | — | — | ✅ OK | — |
| Admin → Criar Ponto | POST | `/pontos-entrega` | `POST /pontos-entrega` | ✅ | JWT + ADMIN | Sim | `CreatePontoEntregaDto` | `CreatePontoEntregaDto` | ✅ OK | — |
| Admin → Editar Ponto | PATCH | `/pontos-entrega/:id` | `PATCH /pontos-entrega/:id` | ✅ | JWT + ADMIN | Sim | `UpdatePontoEntregaDto` | `UpdatePontoEntregaDto` | ✅ OK | — |
| Admin → Toggle Ativo | PATCH | `/pontos-entrega/:id/toggle-ativo` | `PATCH /pontos-entrega/:id/toggle-ativo` | ✅ | JWT + ADMIN | Sim | — | — | ✅ OK | — |
| Admin → Remover Ponto | DELETE | `/pontos-entrega/:id` | `DELETE /pontos-entrega/:id` | ✅ | JWT + ADMIN | Sim | — | — | ✅ OK | — |
| Mapa → Mover Ponto | PUT | `/pontos-entrega/:id/posicao` | `PUT /pontos-entrega/:id/posicao` | ✅ | JWT + ADMIN | Sim | `AtualizarPosicaoDto` | `AtualizarPosicaoDto` | ✅ OK | — |

---

## 15. Analytics

**Frontend:** `analyticsService.ts`, `rankingService.ts`  
**Backend:** `analytics.controller.ts` (`@Controller('analytics')`) + `pedido-analytics.controller.ts` (`@Controller('analytics/pedidos')`)

| Tela/Componente | Método | Endpoint Frontend | Controller Backend | Existe? | Auth | Tenant | Payload Enviado | DTO Esperado | Status | Correção |
|-----------------|--------|-------------------|--------------------|---------|------|--------|-----------------|--------------|--------|----------|
| Relatórios → Geral | GET | `/analytics/pedidos/relatorio-geral?...` | `PedidoAnalyticsController.GET /relatorio-geral` | ✅ | JWT + ADMIN | Sim | query params | `FiltroRelatorioDto` | ⚠️ RISCO | Ver nota abaixo |
| Relatórios → Tempos | GET | `/analytics/pedidos/tempos?...` | `PedidoAnalyticsController.GET /tempos` | ✅ | JWT + ADMIN/GARCOM | Sim | query params | `FiltroRelatorioDto` | ⚠️ RISCO | Ver nota abaixo |
| Ranking → Garçons | GET | `/analytics/garcons/ranking?...` | `AnalyticsController.GET garcons/ranking` | ✅ | JWT + ADMIN/GERENTE/GARCOM | Sim | `?periodo&ambienteId&limite` | — | ✅ OK | — |
| Ranking → Estatísticas Garçom | GET | `/analytics/garcons/:id/estatisticas?...` | `AnalyticsController.GET garcons/:id/estatisticas` | ✅ | JWT + ADMIN/GERENTE/GARCOM | Sim | `?periodo` | — | ✅ OK | — |

> **⚠️ RISCO — Rota Duplicada em `/analytics/pedidos/*`:**
>
> Dois controllers NestJS registram o **mesmo prefixo** para rotas de analytics de pedidos:
> - `AnalyticsController` (`@Controller('analytics')`) define `@Get('pedidos/relatorio-geral')` e `@Get('pedidos/tempos')`
> - `PedidoAnalyticsController` (`@Controller('analytics/pedidos')`) define `@Get('relatorio-geral')` e `@Get('tempos')`
>
> Isso resulta em **duas rotas com o mesmo path** `/analytics/pedidos/relatorio-geral`. NestJS usa o controller registrado **primeiro no módulo** — comportamento não determinístico em refactoring. Como o sistema funciona atualmente, a ordem está correta, mas isso é uma **dívida técnica**.
>
> **Correção recomendada (futura, não aplicar agora):** Remover as rotas duplicadas de `AnalyticsController` que conflitam com `PedidoAnalyticsController`.

---

## 16. Medalhas / Ranking

**Frontend:** `rankingService.ts`  
**Backend:** `medalha.controller.ts` — `@Controller('medalhas')`

| Tela/Componente | Método | Endpoint Frontend | Controller Backend | Existe? | Auth | Tenant | Payload Enviado | DTO Esperado | Status | Correção |
|-----------------|--------|-------------------|--------------------|---------|------|--------|-----------------|--------------|--------|----------|
| Ranking → Medalhas Garçom | GET | `/medalhas/garcom/:garcomId` | `GET /medalhas/garcom/:garcomId` | ✅ | JWT + ADMIN/GARCOM | Sim | — | — | ✅ OK | — |
| Ranking → Progresso Medalhas | GET | `/medalhas/garcom/:garcomId/progresso` | `GET /medalhas/garcom/:garcomId/progresso` | ✅ | JWT + ADMIN/GARCOM | Sim | — | — | ✅ OK | — |
| Ranking → Verificar Novas | GET | `/medalhas/garcom/:garcomId/verificar` | `GET /medalhas/garcom/:garcomId/verificar` | ✅ | JWT + ADMIN/GARCOM | Sim | — | — | ✅ OK | — |

---

## 17. Avaliações

**Frontend:** `avaliacaoService.ts`  
**Backend:** `avaliacao.controller.ts` — `@Controller('avaliacoes')`

| Tela/Componente | Método | Endpoint Frontend | Controller Backend | Existe? | Auth | Tenant | Payload Enviado | DTO Esperado | Status | Correção |
|-----------------|--------|-------------------|--------------------|---------|------|--------|-----------------|--------------|--------|----------|
| Cliente → Criar Avaliação | POST | `/avaliacoes` | `POST /avaliacoes` | ✅ | Público | Via X-Tenant-ID | `CreateAvaliacaoDto` | `CreateAvaliacaoDto` | ✅ OK | — |
| Admin → Listar Avaliações | GET | `/avaliacoes` | `GET /avaliacoes` | ✅ | JWT + ADMIN | Sim | `?dataInicio&dataFim` | — | ✅ OK | — |
| Admin → Estatísticas | GET | `/avaliacoes/estatisticas` | `GET /avaliacoes/estatisticas` | ✅ | JWT + ADMIN/CAIXA | Sim | `?dataInicio&dataFim` | — | ✅ OK | — |
| Dashboard → Estatísticas Hoje | GET | `/avaliacoes/estatisticas/hoje` | `GET /avaliacoes/estatisticas/hoje` | ✅ | JWT | Sim | — | — | ✅ OK | — |

---

## 18. Super Admin

**Frontend:** `superAdminService.ts`  
**Backend:** `super-admin.controller.ts` — `@Controller('super-admin')`

| Tela/Componente | Método | Endpoint Frontend | Controller Backend | Existe? | Auth | Tenant | Payload Enviado | DTO Esperado | Status | Correção |
|-----------------|--------|-------------------|--------------------|---------|------|--------|-----------------|--------------|--------|----------|
| SA → Métricas | GET | `/super-admin/metrics` | `GET /super-admin/metrics` | ✅ | JWT+SA | SkipTenant | — | — | ✅ OK | — |
| SA → Listar Tenants | GET | `/super-admin/tenants` | `GET /super-admin/tenants` | ✅ | JWT+SA | SkipTenant | — | — | ✅ OK | — |
| SA → Detalhe Tenant | GET | `/super-admin/tenants/:id` | `GET /super-admin/tenants/:id` | ✅ | JWT+SA | SkipTenant | — | — | ✅ OK | — |
| SA → Criar Tenant | POST | `/super-admin/tenants` | `POST /super-admin/tenants` | ✅ | JWT+SA | SkipTenant | `CreateTenantDto` | `CreateTenantDto` | ✅ OK | — |
| SA → Suspender Tenant | POST | `/super-admin/tenants/:id/suspend` | `POST /super-admin/tenants/:id/suspend` | ✅ | JWT+SA | SkipTenant | `{ motivo }` | — | ✅ OK | — |
| SA → Reativar Tenant | POST | `/super-admin/tenants/:id/reactivate` | `POST /super-admin/tenants/:id/reactivate` | ✅ | JWT+SA | SkipTenant | — | — | ✅ OK | — |
| SA → Alterar Plano | PATCH | `/super-admin/tenants/:id/plan` | `PATCH /super-admin/tenants/:id/plan` | ✅ | JWT+SA | SkipTenant | `{ plano }` | — | ✅ OK | — |
| SA → Verificar Slug | GET | `/super-admin/slugs/:slug/available` | `GET /super-admin/slugs/:slug/available` | ✅ | JWT+SA | SkipTenant | — | — | ✅ OK | — |
| SA → Atualizar Tenant | PUT | `/super-admin/tenants/:id` | `PUT /super-admin/tenants/:id` | ✅ | JWT+SA | SkipTenant | `{ nome?, cnpj?, config? }` | — | ✅ OK | — |
| SA → Reset Senha Admin | POST | `/super-admin/tenants/:id/reset-admin-password` | `POST /super-admin/tenants/:id/reset-admin-password` | ✅ | JWT+SA | SkipTenant | `{ novaSenha }` | — | ✅ OK | — |
| SA → Funcionários Tenant | GET | `/super-admin/tenants/:id/funcionarios` | `GET /super-admin/tenants/:id/funcionarios` | ✅ | JWT+SA | SkipTenant | — | — | ✅ OK | — |
| SA → Soft Delete Tenant | DELETE | `/super-admin/tenants/:id` | `DELETE /super-admin/tenants/:id` | ✅ | JWT+SA | SkipTenant | — | — | ✅ OK | — |
| SA → Hard Delete Tenant | DELETE | `/super-admin/tenants/:id/hard` | `DELETE /super-admin/tenants/:id/hard` | ✅ | JWT+SA | SkipTenant | — | — | ✅ OK | — |
| SA → Empresa Tenant | GET | `/super-admin/tenants/:id/empresa` | `GET /super-admin/tenants/:id/empresa` | ✅ | JWT+SA | SkipTenant | — | — | ✅ OK | — |
| SA → Editar Empresa Tenant | PATCH | `/super-admin/tenants/:id/empresa` | `PATCH /super-admin/tenants/:id/empresa` | ✅ | JWT+SA | SkipTenant | `{ nomeFantasia?, razaoSocial?, ... }` | — | ✅ OK | — |

---

## 19. Planos

**Frontend:** `planService.ts`  
**Backend:** `plan.controller.ts` — `@Controller('plans')`

| Tela/Componente | Método | Endpoint Frontend | Controller Backend | Existe? | Auth | Tenant | Payload Enviado | DTO Esperado | Status | Correção |
|-----------------|--------|-------------------|--------------------|---------|------|--------|-----------------|--------------|--------|----------|
| Landing → Planos Públicos | GET | `/plans/public` | `GET /plans/public` | ✅ | Público | Não | — | — | ✅ OK | — |
| SA → Listar Features | GET | `/plans/features` | `GET /plans/features` | ✅ | Público | Não | — | — | ✅ OK | — |
| SA → Listar Planos | GET | `/plans` | `GET /plans` | ✅ | JWT+SA | Não | `?includeInactive` | — | ✅ OK | — |
| SA → Plano por ID | GET | `/plans/:id` | `GET /plans/:id` | ✅ | JWT+SA | Não | — | — | ✅ OK | — |
| SA → Criar Plano | POST | `/plans` | `POST /plans` | ✅ | JWT+SA | Não | `CreatePlanDto` | `CreatePlanDto` | ✅ OK | — |
| SA → Editar Plano | PATCH | `/plans/:id` | `PATCH /plans/:id` | ✅ | JWT+SA | Não | `UpdatePlanDto` | `UpdatePlanDto` | ✅ OK | — |
| SA → Desativar Plano | DELETE | `/plans/:id` | `DELETE /plans/:id` | ✅ | JWT+SA | Não | — | — | ✅ OK | — |

> **Nota:** `plan-features.controller.ts` está em `@Controller('plan')` (singular) e expõe `GET /plan/features` e `GET /plan/compare` — são rotas **distintas** das do `plan.controller.ts`. Não há conflito.

---

## 20. Pagamentos

**Frontend:** `paymentService.ts`  
**Backend:** `payment.controller.ts` — `@Controller('payments')`

| Tela/Componente | Método | Endpoint Frontend | Controller Backend | Existe? | Auth | Tenant | Payload Enviado | DTO Esperado | Status | Correção |
|-----------------|--------|-------------------|--------------------|---------|------|--------|-----------------|--------------|--------|----------|
| Upgrade → Gateways | GET | `/payments/gateways` | `GET /payments/gateways` | ✅ | JWT | Sim | — | — | ✅ OK | — |
| Upgrade → Checkout | POST | `/payments/checkout` | `POST /payments/checkout` | ✅ | JWT | Sim | `CreateCheckoutDto` | `CreateCheckoutDto` | ✅ OK | — |
| Upgrade → Assinatura | POST | `/payments/subscription` | `POST /payments/subscription` | ✅ | JWT | Sim | `CreateCheckoutDto` | — | ✅ OK | — |
| Upgrade → Ver Assinatura | GET | `/payments/subscription` | `GET /payments/subscription` | ✅ | JWT | Sim | — | — | ✅ OK | — |
| Upgrade → Cancelar | POST | `/payments/subscription/cancel` | `POST /payments/subscription/cancel` | ✅ | JWT | Sim | `{ reason? }` | — | ✅ OK | — |
| Admin → Histórico | GET | `/payments/transactions` | `GET /payments/transactions` | ✅ | JWT | Sim | — | — | ✅ OK | — |
| SA → Configs Gateways | GET | `/payments/admin/configs` | `GET /payments/admin/configs` | ✅ | JWT+SA | Não | — | — | ✅ OK | — |
| SA → Atualizar Config | PUT | `/payments/admin/configs/:gateway` | `PUT /payments/admin/configs/:gateway` | ✅ | JWT+SA | Não | `Partial<PaymentConfig>` | — | ✅ OK | — |

---

## 21. LGPD / Privacidade

**Frontend:** `CentralPrivacidadeClient.tsx` (direto, sem service dedicado)  
**Backend:** `privacy-request.controller.ts`, `admin-privacy-request.controller.ts`

| Tela/Componente | Método | Endpoint Frontend | Controller Backend | Existe? | Auth | Tenant | Payload Enviado | DTO Esperado | Status | Correção |
|-----------------|--------|-------------------|--------------------|---------|------|--------|-----------------|--------------|--------|----------|
| Central Privacidade → Solicitar | POST | `/privacy-requests` | `POST /privacy-requests` | ✅ | Público | SkipTenant | `CreatePrivacyRequestDto` | `CreatePrivacyRequestDto` | ✅ OK | — |
| Admin LGPD → Listar Solicitações | GET | `/admin/privacy-requests` | `GET /admin/privacy-requests` | ✅ | JWT+ADMIN | Sim | — | — | ✅ OK | — |
| Admin LGPD → Atualizar Status | PATCH | `/admin/privacy-requests/:id` | `PATCH /admin/privacy-requests/:id` | ✅ | JWT+ADMIN | Sim | `{ status }` | — | ✅ OK | — |

---

## 22. Onboarding / Registro Público

**Frontend:** `primeiro-acesso/page.tsx` (componente, sem service dedicado)  
**Backend:** `public-registration.controller.ts` — `@Controller('registro')`

| Tela/Componente | Método | Endpoint Frontend | Controller Backend | Existe? | Auth | Tenant | Payload Enviado | DTO Esperado | Status | Correção |
|-----------------|--------|-------------------|--------------------|---------|------|--------|-----------------|--------------|--------|----------|
| Primeiro Acesso → Registrar Tenant | POST | `/registro` | `POST /registro` | ✅ | Público | SkipTenant | `{ nome, email, senha, nomeFantasia, ... }` | `PublicRegistrationDto` | ✅ OK | — |

---

## 23. Endpoints Backend Sem Uso no Frontend

Endpoints **confirmados** no backend mas não chamados pelos serviços analisados. Podem ser usados em páginas não rastreadas ou são funcionalidades futuras.

| Endpoint Backend | Controller | Motivo |
|------------------|------------|--------|
| `GET /auth/debug-login` | `AuthController` | Diagnóstico temporário — recomenda-se remover em produção |
| `POST /auth/logout-all` | `AuthController` | Funcionalidade não exposta na UI |
| `GET /auth/sessions` | `AuthController` | Funcionalidade não exposta na UI |
| `DELETE /auth/sessions/:id` | `AuthController` | Funcionalidade não exposta na UI |
| `GET /funcionarios/meu-perfil` | `FuncionarioController` | Pode ser chamado diretamente de componentes |
| `PATCH /funcionarios/meu-perfil` | `FuncionarioController` | Idem |
| `PATCH /funcionarios/alterar-senha` | `FuncionarioController` | Idem |
| `POST /funcionarios/registro` | `FuncionarioController` | Primeiro usuário (fluxo legacy) |
| `GET /comandas/recuperar` | `ComandaController` | Recuperação por CPF/código — verificar uso em telas de cliente |
| `GET /comandas/:id/agregados` | `ComandaController` | Acompanhantes — verificar uso |
| `GET /analytics/garcons/performance` | `AnalyticsController` | Dashboard analytics — não chamado via service |
| `GET /analytics/ambientes/performance` | `AnalyticsController` | Idem |
| `GET /analytics/produtos/mais-vendidos` | `AnalyticsController` | Idem |
| `GET /plan/features` | `PlanFeaturesController` | Features do plano atual do tenant |
| `GET /plan/compare` | `PlanFeaturesController` | Comparação de planos |
| `POST /super-admin/tenants/:id/resend-welcome-email` | `SuperAdminController` | Funcionalidade não exposta no frontend atual |
| `POST /super-admin/tenants/:id/generate-password-link` | `SuperAdminController` | Idem |
| `GET /audit/...` | `AuditController` | Auditoria — sem tela dedicada no frontend |
| `GET /internal/...` | `InternalStatusController` | Métricas internas — acesso restrito |
| `GET /health` | `HealthController` | Health check via BFF (`/api/health`) |
| `GET /setup` | `CreateSuperAdminController` | Setup inicial — deve estar desabilitado em produção |

---

## 24. Resumo de Divergências

### ✅ Status Geral

**Total de endpoints mapeados:** ~110 chamadas frontend  
**OK (alinhados):** ~105  
**Riscos documentados:** 2  
**Divergências críticas:** 0  
**Correções seguras aplicadas:** 0 necessárias (nenhuma divergência de método/path/campo encontrada)

### ⚠️ Riscos — Status Pós Fase 6A

| # | Área | Descrição | Risco | Status | Ação |
|---|------|-----------|-------|--------|------|
| R-01 | Analytics | Dois controllers (`AnalyticsController` e `PedidoAnalyticsController`) registram as mesmas rotas `/analytics/pedidos/relatorio-geral` e `/analytics/pedidos/tempos`. | Médio | ⚠️ Documentado | Métodos duplicados em `AnalyticsController` marcados `@deprecated`. `PedidoAnalyticsController` definido como canônico. Remoção do `AnalyticsController` agendada para fase futura. |
| R-02 | Comandas | `getComandasByPontoEntrega()` filtrava client-side | Baixo (performance) | ✅ Corrigido | Endpoint `GET /comandas/ponto-entrega/:pontoEntregaId` criado no backend. Frontend atualizado. |
| R-03 | Auth | `GET /auth/debug-login` exposto em produção sem autenticação | Segurança | ✅ Corrigido | Feature flag `AUTH_DEBUG_LOGIN_ENABLED` adicionada. Retorna `404` quando desabilitada (padrão). |

### ❌ Divergências Críticas

**Nenhuma encontrada.**

---

## 25. Correções Aplicadas

### Fase 6 — Auditoria (2026-05-09)
Nenhuma correção necessária. ~110 endpoints mapeados, todos alinhados em método, path e payload.

### Fase 6A — Mitigação de Riscos (2026-05-09)

| Risco | Arquivo(s) Alterado(s) | Descrição |
|-------|------------------------|-----------|
| R-03 | `backend/src/auth/auth.controller.ts` | `NotFoundException` quando `AUTH_DEBUG_LOGIN_ENABLED !== 'true'` |
| R-03 | `backend/.env.example` | Variável `AUTH_DEBUG_LOGIN_ENABLED` documentada (comentada) |
| R-03 | `docs/archive/2026-05-docs-cleanup/auth-debug-login-historico.md` | Documentação histórica do endpoint (arquivada 2026-05-24) |
| R-01 | `backend/src/modulos/analytics/analytics.controller.ts` | Métodos duplicados marcados `@deprecated` com plano de remoção |
| R-01 | `backend/src/modulos/pedido/pedido-analytics.controller.ts` | Marcado como controller canônico |
| R-02 | `backend/src/modulos/comanda/comanda.service.ts` | `findByPontoEntrega()` adicionado |
| R-02 | `backend/src/modulos/comanda/comanda.controller.ts` | `GET /comandas/ponto-entrega/:pontoEntregaId` adicionado |
| R-02 | `frontend/src/services/comandaService.ts` | `getComandasByPontoEntrega()` usa endpoint dedicado |

### Validação Fase 6A
- Backend build: ✅ exit 0
- Backend tests: ✅ 30 suites, 354 tests — ALL PASSING
- Frontend build: ✅ exit 0

---

## Validação Pós-Auditoria

Checklist de validação a executar após esta fase:

- [ ] `npm run build` — frontend (exit 0)
- [ ] `npm run build` — backend (exit 0)
- [ ] Testes existentes passam (`npm run test`)
- [ ] Login + refresh funcionando
- [ ] Super admin: listar tenants
- [ ] Admin: criar/editar funcionário
- [ ] Admin: criar/editar produto
- [ ] Admin: ambientes e mesas
- [ ] Operacional: abrir comanda + pedido
- [ ] Cozinha: atualizar status item
- [ ] Caixa: abrir/fechar caixa
- [ ] Eventos: criar evento + landing page
- [ ] Onboarding: registro público

---

*Última atualização: 2026-05-09 — Fase 6 Auditoria*
