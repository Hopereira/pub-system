# Auditoria — Ajuda Teleguiada do Admin Tenant
**Data:** 2026-05-10  
**Status:** Entrega 1 implementada (P0 tour)

---

## Mapa de Telas Admin

| Tela | Rota | Botões principais | Links / Ações | Menus 3 pontos | Ajuda necessária | Prioridade |
|---|---|---|---|---|---|---|
| Dashboard | `/dashboard` | — | Cards de métricas, atalhos para módulos | — | Visão geral, cards explicativos | P0 |
| Sidebar | (layout) | — | Todos os módulos | — | Explicar cada seção | P0 |
| Empresa | `/dashboard/admin/empresa` | Salvar | Formulário completo | — | Dados do estabelecimento, CNPJ, slug | P0 |
| Funcionários | `/dashboard/admin/funcionarios` | Novo Funcionário | Tabela de funcionários | Editar, Inativar, Redefinir senha | Cadastro, cargos, permissões | P0 |
| Cardápio | `/dashboard/admin/cardapio` | Novo Produto | Tabela de produtos | Editar, Desativar, Upload foto | Produtos, categorias, preços | P0 |
| Mesas | `/dashboard/admin/mesas` | Nova Mesa | Tabela de mesas, QR Code de comanda | Editar, Excluir | Mesas, ambientes, QR code de comanda | P0 |
| Ambientes | `/dashboard/admin/ambientes` | Novo Ambiente | Tabela de ambientes | Editar, Excluir | PREPARO vs ATENDIMENTO | P1 |
| Pontos de Entrega | `/dashboard/admin/pontos-entrega` | Novo Ponto | Tabela de pontos | Editar, Excluir | Balcão, retirada | P1 |
| Agenda de Eventos | `/dashboard/admin/agenda-eventos` | Novo Evento | Tabela de eventos, QR Code | Editar, Publicar, Excluir | Criação, página pública | P1 |
| Páginas de Boas-Vindas | `/dashboard/admin/paginas-evento` | Nova Página | Tabela de páginas | Editar, Ativar | Tema, imagem, personalização | P2 |
| Caixa | `/caixa` | — | Dashboard caixa | — | Visão geral do caixa | P1 |
| Terminal de Caixa | `/caixa/terminal` | Buscar | Campo de busca | — | Busca por nome/CPF/mesa | P1 |
| Comandas Abertas | `/caixa/comandas-abertas` | — | Lista de comandas | Fechar, Detalhes | Gerenciar comandas | P1 |
| Gestão de Caixas | `/caixa/gestao` | Abrir Caixa | Lista de caixas | Fechar, Detalhes | Abrir/fechar caixa | P1 |
| Gestão de Pedidos | `/dashboard/gestaopedidos` | — | Kanban pedidos | — | Supervisão operacional | P1 |
| Mapa de Mesas | `/dashboard/operacional/mesas` | — | Grid visual | — | Status das mesas em tempo real | P1 |
| Relatórios | `/dashboard/relatorios` | Filtrar | Gráficos, métricas | — | Analytics de vendas | P2 |
| Slug e URL | `/dashboard/admin/configuracoes/slug` | Salvar | Campo de slug | — | URL pública do estabelecimento | P2 |
| Backup/Exportação | `/dashboard/admin/configuracoes/backup` | Exportar | — | — | Download dos dados | P2 |
| Mídias e Fotos | `/dashboard/admin/configuracoes/midias` | Upload | Galeria | Excluir | Fotos do cardápio | P2 |
| Meu Plano | `/dashboard/configuracoes/plano` | Upgrade | Lista de planos | — | Limites, upgrade | P3 |
| Meu Perfil | `/dashboard/perfil` | Salvar | Formulário | — | Dados pessoais, senha | P3 |

---

## Classificação por Prioridade

### P0 — Essencial para começar (Entrega 1)
- Dashboard
- Sidebar
- Empresa
- Funcionários
- Cardápio
- Mesas

### P1 — Operação diária (Entrega 2)
- Ambientes
- Pontos de Entrega
- Agenda de Eventos
- Caixa / Terminal / Comandas / Gestão
- Gestão de Pedidos
- Mapa de Mesas

### P2 — Configurações avançadas (Entrega 3)
- Páginas de Boas-Vindas
- Relatórios
- Slug e URL
- Backup / Exportação
- Mídias e Fotos

### P3 — Recursos menos usados (Entrega 4)
- Meu Plano
- Meu Perfil

---

## Elementos com `data-help-id` planejados (Entrega 1 — P0)

| data-help-id | Elemento | Tela |
|---|---|---|
| `admin-sidebar` | aside da sidebar | Layout |
| `admin-dashboard-overview` | card de métricas no topo | Dashboard |
| `admin-empresa-form` | formulário de empresa | Empresa |
| `admin-empresa-save` | botão salvar empresa | Empresa |
| `admin-funcionarios-table` | tabela de funcionários | Funcionários |
| `admin-funcionarios-new` | botão Novo Funcionário | Funcionários |
| `admin-cardapio-table` | tabela de produtos | Cardápio |
| `admin-cardapio-new` | botão Novo Produto | Cardápio |
| `admin-mesas-table` | tabela de mesas | Mesas |
| `admin-mesas-new` | botão Nova Mesa | Mesas |

---

## Decisões de Arquitetura

1. **Sem biblioteca externa** — implementado com React puro + shadcn/ui existente
2. **Persistência** — localStorage (`pubsystem.guidedHelp.*`) na Entrega 1; banco em fase futura
3. **SSR-safe** — todos os acessos a localStorage dentro de `useEffect` ou com `typeof window !== 'undefined'`
4. **Sem bloqueio** — o overlay destaca sem bloquear interação com a página
5. **Permissões** — tour filtrado por `user.cargo`; ADMIN vê tudo; outros cargos ignoram
6. **Tenants antigos** — ajuda começa desligada; convite aparece apenas se `pubsystem.guidedHelp.dismissed` não existe
7. **Tenants novos** — convite é mostrado automaticamente na primeira visita ao dashboard
