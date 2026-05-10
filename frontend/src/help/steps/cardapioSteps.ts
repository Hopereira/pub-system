import type { HelpStep } from '@/components/help/GuidedHelpContext';

export const cardapioSteps: HelpStep[] = [
  {
    id: 'cardapio-table',
    route: '/dashboard/admin/cardapio',
    selector: 'admin-cardapio-table',
    title: 'Seus produtos',
    description:
      'Veja todos os produtos cadastrados no cardápio. Cada item mostra nome, categoria, preço e o ambiente de preparo onde será produzido.',
    position: 'bottom',
    priority: 'P0',
    roles: ['ADMIN'],
  },
  {
    id: 'cardapio-new',
    route: '/dashboard/admin/cardapio',
    selector: 'admin-cardapio-new',
    title: 'Cadastrar produto',
    description:
      'Clique aqui para adicionar um novo item ao cardápio. Você vai definir nome, preço, categoria, ambiente de preparo e pode adicionar uma foto.',
    position: 'bottom',
    priority: 'P0',
    roles: ['ADMIN'],
  },
  {
    id: 'cardapio-edit-btn',
    route: '/dashboard/admin/cardapio',
    selector: 'admin-cardapio-edit',
    title: 'Editar produto',
    description:
      'Atualize nome, preço, descrição, foto ou categoria do produto. As alterações refletem imediatamente nos cardápios digitais dos clientes.',
    position: 'left',
    priority: 'P2',
    roles: ['ADMIN'],
  },
  {
    id: 'cardapio-delete-btn',
    route: '/dashboard/admin/cardapio',
    selector: 'admin-cardapio-delete',
    title: 'Remover produto',
    description:
      'Remove o produto do cardápio. Itens em pedidos ativos não são afetados. Use para produtos fora de linha ou descontinuados.',
    position: 'left',
    priority: 'P2',
    roles: ['ADMIN'],
  },
];
