import type { HelpStep } from '@/components/help/GuidedHelpContext';

export const funcionariosSteps: HelpStep[] = [
  {
    id: 'funcionarios-table',
    route: '/dashboard/admin/funcionarios',
    selector: 'admin-funcionarios-table',
    title: 'Equipe cadastrada',
    description:
      'Aqui estão todos os funcionários do seu estabelecimento. Cada linha mostra cargo, e-mail e status. Clique no nome para ver os detalhes completos.',
    position: 'bottom',
    priority: 'P0',
    roles: ['ADMIN'],
  },
  {
    id: 'funcionarios-new',
    route: '/dashboard/admin/funcionarios',
    selector: 'admin-funcionarios-new',
    title: 'Adicionar funcionário',
    description:
      'Clique aqui para cadastrar um novo funcionário. Você vai definir nome, e-mail, cargo e uma senha inicial de acesso.',
    position: 'bottom',
    priority: 'P0',
    roles: ['ADMIN'],
  },
  {
    id: 'funcionarios-cargo-badge',
    route: '/dashboard/admin/funcionarios',
    selector: 'admin-funcionarios-cargo',
    title: 'Cargos e permissões',
    description:
      'Cada cargo libera acessos diferentes no sistema. Garçom acessa pedidos e mesas; Caixa acessa comandas; Cozinheiro acessa painéis de preparo; Gerente acessa relatórios.',
    position: 'right',
    priority: 'P2',
    roles: ['ADMIN'],
  },
  {
    id: 'funcionarios-edit-btn',
    route: '/dashboard/admin/funcionarios',
    selector: 'admin-funcionarios-edit',
    title: 'Editar funcionário',
    description:
      'Use este botão para atualizar dados, cargo ou status do funcionário. Você pode alterar o e-mail e redefinir o acesso.',
    position: 'left',
    priority: 'P2',
    roles: ['ADMIN'],
  },
  {
    id: 'funcionarios-delete-btn',
    route: '/dashboard/admin/funcionarios',
    selector: 'admin-funcionarios-delete',
    title: 'Excluir funcionário',
    description:
      'Remove o acesso permanentemente. Funcionários com turno ativo não podem ser excluídos — encerre o turno primeiro. O histórico de pedidos é preservado.',
    position: 'left',
    priority: 'P2',
    roles: ['ADMIN'],
  },
];
