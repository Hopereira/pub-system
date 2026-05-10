import type { HelpStep } from '@/components/help/GuidedHelpContext';

export const planoSteps: HelpStep[] = [
  {
    id: 'plano-resumo-atual',
    route: '/dashboard/configuracoes/plano',
    selector: 'plano-resumo-atual',
    title: 'Seu plano atual',
    description:
      'Aqui você vê qual plano está ativo no seu estabelecimento, o valor mensal e os principais limites disponíveis como mesas e funcionários.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'plano-periodicidade',
    route: '/dashboard/configuracoes/plano',
    selector: 'plano-periodicidade',
    title: 'Mensal ou anual',
    description:
      'Alterne entre os modos de cobrança. O plano anual oferece desconto de 17% em relação ao mensal.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'plano-card-free',
    route: '/dashboard/configuracoes/plano',
    selector: 'plano-card-free',
    title: 'Plano Free',
    description:
      'Ideal para testar a plataforma sem custo. Inclui limites menores de mesas, funcionários, produtos e armazenamento.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'plano-card-basic',
    route: '/dashboard/configuracoes/plano',
    selector: 'plano-card-basic',
    title: 'Plano Basic',
    description:
      'Indicado para bares pequenos e médios que precisam de mais capacidade operacional no dia a dia.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'plano-card-pro',
    route: '/dashboard/configuracoes/plano',
    selector: 'plano-card-pro',
    title: 'Plano Pro',
    description:
      'Plano recomendado para estabelecimentos em crescimento. Mais recursos, limites ampliados e suporte prioritário.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'plano-card-enterprise',
    route: '/dashboard/configuracoes/plano',
    selector: 'plano-card-enterprise',
    title: 'Plano Enterprise',
    description:
      'Voltado para redes e grandes operações. Limites maiores, multi-unidade e recursos avançados de gestão.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'plano-acao-assinar',
    route: '/dashboard/configuracoes/plano',
    selector: 'plano-acao-assinar',
    title: 'Assinar ou alterar plano',
    description:
      'Use o botão de cada plano para fazer upgrade ou downgrade. O valor será calculado proporcionalmente ao período restante.',
    position: 'top',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
];
