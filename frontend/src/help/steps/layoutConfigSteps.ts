import type { HelpStep } from '@/components/help/GuidedHelpContext';

export const layoutConfigSteps: HelpStep[] = [
  {
    id: 'layout-config-voltar',
    route: '/dashboard/mapa/configurar',
    selector: '[data-help-id="layout-config-voltar"]',
    title: 'Voltar',
    description:
      'Use este botão para retornar à lista de ambientes sem perder a navegação do sistema.',
    position: 'right',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'layout-config-titulo',
    route: '/dashboard/mapa/configurar',
    selector: '[data-help-id="layout-config-titulo"]',
    title: 'Configuração do layout',
    description:
      'Aqui você organiza visualmente o salão, posicionando mesas e pontos no mapa do ambiente.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'layout-config-ver-mapa',
    route: '/dashboard/mapa/configurar',
    selector: '[data-help-id="layout-config-ver-mapa"]',
    title: 'Ver mapa operacional',
    description:
      'Use este botão para visualizar o mapa na forma operacional, como ele será usado no dia a dia.',
    position: 'left',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'layout-config-card',
    route: '/dashboard/mapa/configurar',
    selector: '[data-help-id="layout-config-card"]',
    title: 'Configurador de layout',
    description:
      'Esta área reúne os controles principais para montar e ajustar o layout do salão.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'layout-config-nova-mesa',
    route: '/dashboard/mapa/configurar',
    selector: '[data-help-id="layout-config-nova-mesa"]',
    title: 'Adicionar mesa',
    description:
      'Clique aqui para criar uma nova mesa no layout do ambiente. Você poderá escolher o número e depois arrastar para posicionar.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'layout-config-pontos',
    route: '/dashboard/mapa/configurar',
    selector: '[data-help-id="layout-config-pontos"]',
    title: 'Pontos no mapa',
    description:
      'Os pontos de entrega são cadastrados em Admin → Pontos de Entrega e aparecem aqui para serem posicionados no mapa.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'layout-config-resetar',
    route: '/dashboard/mapa/configurar',
    selector: '[data-help-id="layout-config-resetar"]',
    title: 'Resetar',
    description:
      'Use este botão para desfazer as alterações feitas desde o último salvamento e restaurar o layout salvo.',
    position: 'bottom',
    priority: 'P2',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'layout-config-salvar',
    route: '/dashboard/mapa/configurar',
    selector: '[data-help-id="layout-config-salvar"]',
    title: 'Salvar layout',
    description:
      'Depois de organizar mesas e pontos, clique aqui para salvar as posições do ambiente.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'layout-config-instrucoes',
    route: '/dashboard/mapa/configurar',
    selector: '[data-help-id="layout-config-instrucoes"]',
    title: 'Como usar o mapa',
    description:
      'Siga estas dicas para arrastar mesas e pontos, alinhar os elementos na grade e organizar melhor o salão.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'layout-config-canvas',
    route: '/dashboard/mapa/configurar',
    selector: '[data-help-id="layout-config-canvas"]',
    title: 'Área do mapa',
    description:
      'Esta grade representa o salão. Arraste as mesas e os pontos para organizar o espaço da forma desejada. Os elementos se alinham automaticamente à grade.',
    position: 'top',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'layout-config-mesa-exemplo',
    route: '/dashboard/mapa/configurar',
    selector: '[data-help-id="layout-config-mesa-exemplo"]',
    title: 'Mesas no layout',
    description:
      'Cada bloco representa uma mesa. Arraste para reposicionar. Ao clicar, você pode ajustar posição, dimensões e rotação pelo painel de propriedades.',
    position: 'right',
    priority: 'P2',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'layout-config-ponto-exemplo',
    route: '/dashboard/mapa/configurar',
    selector: '[data-help-id="layout-config-ponto-exemplo"]',
    title: 'Ponto no mapa',
    description:
      'Este ícone representa um ponto de entrega no layout. Arraste para posicioná-lo dentro do salão como referência operacional.',
    position: 'right',
    priority: 'P2',
    roles: ['ADMIN', 'GERENTE'],
  },
];
