import type { HelpStep } from '@/components/help/GuidedHelpContext';

export const mesasSteps: HelpStep[] = [
  {
    id: 'mesas-table',
    route: '/dashboard/admin/mesas',
    selector: 'admin-mesas-table',
    title: 'Lista de mesas',
    description:
      'Aqui estão todas as mesas cadastradas. Cada uma está associada a um ambiente de atendimento (salão, varanda, etc.) e tem um status em tempo real.',
    position: 'bottom',
    priority: 'P0',
    roles: ['ADMIN'],
  },
  {
    id: 'mesas-new',
    route: '/dashboard/admin/mesas',
    selector: 'admin-mesas-new',
    title: 'Criar mesa e QR Code',
    description:
      'Crie uma nova mesa informando número e ambiente. O sistema gera automaticamente um QR Code para que clientes possam acompanhar a comanda.',
    position: 'bottom',
    priority: 'P0',
    roles: ['ADMIN'],
  },
  {
    id: 'mesas-status-badge',
    route: '/dashboard/admin/mesas',
    selector: 'admin-mesas-status',
    title: 'Status da mesa',
    description:
      'Verde indica mesa LIVRE. Vermelho indica mesa OCUPADA com comanda aberta. Mesas ocupadas não podem ser excluídas até o fechamento da comanda.',
    position: 'left',
    priority: 'P2',
    roles: ['ADMIN'],
  },
  {
    id: 'mesas-edit-btn',
    route: '/dashboard/admin/mesas',
    selector: 'admin-mesas-edit',
    title: 'Editar mesa',
    description:
      'Atualize o número ou o ambiente da mesa. Útil quando houver reorganização do salão ou mudança de layout.',
    position: 'left',
    priority: 'P2',
    roles: ['ADMIN'],
  },
  {
    id: 'mesas-delete-btn',
    route: '/dashboard/admin/mesas',
    selector: 'admin-mesas-delete',
    title: 'Excluir mesa',
    description:
      'Remove a mesa do sistema. Só é possível excluir mesas com status LIVRE. Mesas com comanda aberta devem ser fechadas antes.',
    position: 'left',
    priority: 'P2',
    roles: ['ADMIN'],
  },
];
