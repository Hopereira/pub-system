import type { HelpStep } from '@/components/help/GuidedHelpContext';

export const empresaSteps: HelpStep[] = [
  {
    id: 'empresa-form',
    route: '/dashboard/admin/empresa',
    selector: 'admin-empresa-form',
    title: 'Dados do estabelecimento',
    description:
      'Preencha aqui o nome fantasia, razão social, endereço e telefone do seu bar ou restaurante.',
    position: 'bottom',
    priority: 'P0',
    roles: ['ADMIN'],
  },
  {
    id: 'empresa-cnpj',
    route: '/dashboard/admin/empresa',
    selector: 'admin-empresa-cnpj',
    title: 'CNPJ',
    description:
      'O CNPJ é cadastrado uma única vez e não pode ser alterado depois. Confira antes de salvar.',
    position: 'bottom',
    priority: 'P0',
    roles: ['ADMIN'],
  },
  {
    id: 'empresa-save',
    route: '/dashboard/admin/empresa',
    selector: 'admin-empresa-save',
    title: 'Salvar alterações',
    description:
      'Após preencher ou atualizar os dados, clique aqui para salvar. As informações ficam visíveis para sua equipe.',
    position: 'top',
    priority: 'P0',
    roles: ['ADMIN'],
  },
];
