import type { HelpStep } from '@/components/help/GuidedHelpContext';

/**
 * Tour Geral dos Módulos do Administrador Tenant.
 *
 * Objetivo: responder "onde fica cada coisa?" e "para que serve cada módulo?".
 * Não ensina botões — usa o "Como usar esta tela?" para detalhes.
 *
 * Todos os steps apontam para route: '/dashboard' (o tour não navega entre rotas).
 * O selector aponta para o item do Sidebar via data-help-id="module-*".
 * Se o elemento não estiver no DOM (role sem acesso ou mobile), o overlay
 * exibe scrim fullscreen como fallback — comportamento já implementado.
 */
export const adminModulesTourSteps: HelpStep[] = [
  {
    id: 'module-dashboard',
    route: '/dashboard',
    selector: 'module-dashboard',
    title: 'Dashboard',
    description:
      'Visão geral do estabelecimento em tempo real: vendas do dia, mesas ocupadas, pedidos em andamento e principais indicadores.',
    position: 'right',
    priority: 'MODULE_TOUR',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'module-pedidos',
    route: '/dashboard',
    selector: 'module-pedidos',
    title: 'Gestão de Pedidos',
    description:
      'Acompanhe todos os pedidos em aberto, seus status e o fluxo da operação — desde o lançamento até a entrega ao cliente.',
    position: 'right',
    priority: 'MODULE_TOUR',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'module-mesas-mapa',
    route: '/dashboard',
    selector: 'module-mesas-mapa',
    title: 'Mapa de Mesas',
    description:
      'Visualize todas as mesas do salão, quais estão livres, ocupadas ou reservadas, e acesse comandas diretamente pelo mapa.',
    position: 'right',
    priority: 'MODULE_TOUR',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'module-caixa',
    route: '/dashboard',
    selector: 'module-caixa',
    title: 'Caixa',
    description:
      'Controle abertura e fechamento do caixa, receba pagamentos, feche comandas e acompanhe a movimentação financeira do dia.',
    position: 'right',
    priority: 'MODULE_TOUR',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'module-mesas',
    route: '/dashboard',
    selector: 'module-mesas',
    title: 'Gerir Mesas',
    description:
      'Cadastre mesas, defina capacidade e organize a numeração do seu salão. As comandas são abertas pelo garçom ou pelo QR de comanda.',
    position: 'right',
    priority: 'MODULE_TOUR',
    roles: ['ADMIN'],
  },
  {
    id: 'module-cardapio',
    route: '/dashboard',
    selector: 'module-cardapio',
    title: 'Cardápio',
    description:
      'Cadastre produtos, defina preços, categorias, descrições e fotos. Tudo que o cliente vê no QR Code vem daqui.',
    position: 'right',
    priority: 'MODULE_TOUR',
    roles: ['ADMIN'],
  },
  {
    id: 'module-funcionarios',
    route: '/dashboard',
    selector: 'module-funcionarios',
    title: 'Funcionários',
    description:
      'Cadastre sua equipe e defina permissões: garçom, caixa, cozinha, bartender e gerentes. Cada cargo acessa apenas o que precisa.',
    position: 'right',
    priority: 'MODULE_TOUR',
    roles: ['ADMIN'],
  },
  {
    id: 'module-ambientes',
    route: '/dashboard',
    selector: 'module-ambientes',
    title: 'Ambientes',
    description:
      'Organize áreas do estabelecimento: salão, varanda, balcão, bar ou espaços de evento. Ambientes de preparo recebem pedidos automaticamente.',
    position: 'right',
    priority: 'MODULE_TOUR',
    roles: ['ADMIN'],
  },
  {
    id: 'module-pontos-entrega',
    route: '/dashboard',
    selector: 'module-pontos-entrega',
    title: 'Pontos de Entrega',
    description:
      'Configure locais de retirada, como balcão, bar ou ponto de autoatendimento. Usados para identificar onde entregar cada pedido.',
    position: 'right',
    priority: 'MODULE_TOUR',
    roles: ['ADMIN'],
  },
  {
    id: 'module-eventos',
    route: '/dashboard',
    selector: 'module-eventos',
    title: 'Eventos',
    description:
      'Crie eventos com páginas públicas personalizadas para divulgar experiências, festas e promoções do seu estabelecimento.',
    position: 'right',
    priority: 'MODULE_TOUR',
    roles: ['ADMIN'],
  },
  {
    id: 'module-empresa',
    route: '/dashboard',
    selector: 'module-empresa',
    title: 'Empresa',
    description:
      'Configure os dados do estabelecimento: nome fantasia, CNPJ, telefone e endereço. Essas informações aparecem para sua equipe.',
    position: 'right',
    priority: 'MODULE_TOUR',
    roles: ['ADMIN'],
  },
  {
    id: 'module-configuracoes',
    route: '/dashboard',
    selector: 'module-configuracoes',
    title: 'Configurações',
    description:
      'Gerencie o endereço público (slug), exporte backups, organize mídias e fotos do estabelecimento e controle seu plano.',
    position: 'right',
    priority: 'MODULE_TOUR',
    roles: ['ADMIN'],
  },
];
