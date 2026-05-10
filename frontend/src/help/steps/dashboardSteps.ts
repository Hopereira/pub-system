import type { HelpStep } from '@/components/help/GuidedHelpContext';

export const dashboardSteps: HelpStep[] = [
  {
    id: 'dashboard-sidebar',
    route: '/dashboard',
    selector: 'admin-sidebar',
    title: 'Menu principal',
    description:
      'Use o menu lateral para navegar entre as áreas do sistema: mesas, cardápio, funcionários, pedidos e configurações.',
    position: 'right',
    priority: 'P0',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'dashboard-overview',
    route: '/dashboard',
    selector: 'admin-dashboard-overview',
    title: 'Visão geral',
    description:
      'Aqui você acompanha em tempo real os pedidos em andamento, mesas ocupadas e a movimentação do seu estabelecimento.',
    position: 'bottom',
    priority: 'P0',
    roles: ['ADMIN', 'GERENTE'],
  },
];
