import type { HelpStep } from '@/components/help/GuidedHelpContext';

export const ambientesSteps: HelpStep[] = [
  {
    id: 'ambientes-table',
    route: '/dashboard/admin/ambientes',
    selector: 'admin-ambientes-table',
    title: 'Ambientes do estabelecimento',
    description:
      'Aqui estão todos os ambientes cadastrados. Ambientes de PREPARO (cozinha, bar) recebem pedidos. Ambientes de ATENDIMENTO (salão, varanda) têm mesas.',
    position: 'bottom',
    priority: 'P0',
    roles: ['ADMIN'],
  },
  {
    id: 'ambientes-new',
    route: '/dashboard/admin/ambientes',
    selector: 'admin-ambientes-new',
    title: 'Criar ambiente',
    description:
      'Clique aqui para criar um novo ambiente. Defina o tipo (Preparo ou Atendimento) e se será ponto de retirada. Cada ambiente pode receber produtos e mesas específicos.',
    position: 'bottom',
    priority: 'P0',
    roles: ['ADMIN'],
  },
  {
    id: 'ambientes-tipo',
    route: '/dashboard/admin/ambientes',
    selector: 'admin-ambientes-tipo-info',
    title: 'Tipo de ambiente',
    description:
      'Preparo: cozinha, bar, pizzaria — recebem pedidos e notificações. Atendimento: salão, varanda, jardim — têm mesas e aceitam comandas.',
    position: 'right',
    priority: 'P1',
    roles: ['ADMIN'],
  },
  {
    id: 'ambientes-edit-btn',
    route: '/dashboard/admin/ambientes',
    selector: 'admin-ambientes-edit',
    title: 'Editar ambiente',
    description:
      'Atualize nome, descrição, tipo ou configuração de ponto de retirada. Ambientes de atendimento também permitem configurar o layout de mesas.',
    position: 'left',
    priority: 'P2',
    roles: ['ADMIN'],
  },
  {
    id: 'ambientes-delete-btn',
    route: '/dashboard/admin/ambientes',
    selector: 'admin-ambientes-delete',
    title: 'Excluir ambiente',
    description:
      'Ambientes em uso (com produtos ou mesas vinculados) não podem ser excluídos. Remova os vínculos antes de apagar.',
    position: 'left',
    priority: 'P2',
    roles: ['ADMIN'],
  },
];
