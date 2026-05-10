import type { HelpStep } from '@/components/help/GuidedHelpContext';

export const pontosEntregaSteps: HelpStep[] = [
  {
    id: 'pontos-table',
    route: '/dashboard/admin/pontos-entrega',
    selector: 'admin-pontos-table',
    title: 'Pontos de entrega',
    description:
      'Aqui estão os locais configurados para retirada de pedidos. Cada ponto pode estar ativo ou inativo e está vinculado a um ambiente de preparo.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN'],
  },
  {
    id: 'pontos-new',
    route: '/dashboard/admin/pontos-entrega',
    selector: 'admin-pontos-new',
    title: 'Criar ponto de entrega',
    description:
      'Crie um novo local de retirada: balcão do bar, portaria do evento, mesa de apoio, etc. Associe ao ambiente de preparo responsável pelo pedido.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN'],
  },
  {
    id: 'pontos-toggle',
    route: '/dashboard/admin/pontos-entrega',
    selector: 'admin-pontos-toggle',
    title: 'Ativar ou desativar ponto',
    description:
      'Use este botão para ativar ou desativar o ponto sem excluir o cadastro. Pontos inativos ficam invisíveis para garçons e clientes.',
    position: 'left',
    priority: 'P1',
    roles: ['ADMIN'],
  },
  {
    id: 'pontos-edit-btn',
    route: '/dashboard/admin/pontos-entrega',
    selector: 'admin-pontos-edit',
    title: 'Editar ponto',
    description:
      'Atualize nome, descrição, ambiente de preparo ou mesa próxima do ponto de entrega.',
    position: 'left',
    priority: 'P2',
    roles: ['ADMIN'],
  },
  {
    id: 'pontos-delete-btn',
    route: '/dashboard/admin/pontos-entrega',
    selector: 'admin-pontos-delete',
    title: 'Excluir ponto',
    description:
      'Remove o ponto de entrega permanentemente. Desative-o primeiro se quiser preservar o histórico sem deixá-lo visível na operação.',
    position: 'left',
    priority: 'P2',
    roles: ['ADMIN'],
  },
];
