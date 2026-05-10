import type { HelpStep } from '@/components/help/GuidedHelpContext';

export const slugSteps: HelpStep[] = [
  {
    id: 'slug-warning',
    route: '/dashboard/admin/configuracoes/slug',
    selector: 'admin-slug-warning',
    title: 'Atenção ao trocar o endereço',
    description:
      'Ao trocar o endereço, os QR Codes e links antigos deixam de funcionar. O sistema exige confirmação dupla justamente para evitar trocas acidentais.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN'],
  },
  {
    id: 'slug-input',
    route: '/dashboard/admin/configuracoes/slug',
    selector: 'admin-slug-input',
    title: 'Alterar o endereço',
    description:
      'Digite aqui o novo endereço desejado. Use apenas letras minúsculas, números e hífens. Exemplo: bar-do-ze-123.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN'],
  },
  {
    id: 'slug-save',
    route: '/dashboard/admin/configuracoes/slug',
    selector: 'admin-slug-save',
    title: 'Confirmar alteração',
    description:
      'Clique uma vez para preparar a troca e uma segunda vez para confirmar. Esse passo duplo protege você de erros.',
    position: 'top',
    priority: 'P1',
    roles: ['ADMIN'],
  },
  {
    id: 'slug-current-url',
    route: '/dashboard/admin/configuracoes/slug',
    selector: 'admin-slug-current-url',
    title: 'Endereço público atual',
    description:
      'Este é o link público do seu estabelecimento na plataforma. É o endereço que você compartilha com os clientes e divulga nas redes sociais.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN'],
  },
];

export const backupSteps: HelpStep[] = [
  {
    id: 'backup-header',
    route: '/dashboard/admin/configuracoes/backup',
    selector: 'admin-backup-header',
    title: 'Backup dos seus dados',
    description:
      'Aqui você exporta os dados do seu estabelecimento em formato seguro para guardar como backup ou migrar de plataforma.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN'],
  },
  {
    id: 'backup-export-empresa',
    route: '/dashboard/admin/configuracoes/backup',
    selector: 'admin-backup-export-empresa',
    title: 'Exportar dados da empresa',
    description:
      'Baixa nome, CNPJ, endereço e outras informações básicas do cadastro da empresa.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN'],
  },
  {
    id: 'backup-export-cardapio',
    route: '/dashboard/admin/configuracoes/backup',
    selector: 'admin-backup-export-cardapio',
    title: 'Exportar cardápio',
    description:
      'Baixa todos os produtos, preços, categorias e configurações de ambientes em um arquivo JSON.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN'],
  },
  {
    id: 'backup-export-operacional',
    route: '/dashboard/admin/configuracoes/backup',
    selector: 'admin-backup-export-operacional',
    title: 'Exportar dados operacionais',
    description:
      'Baixa funcionários (sem senhas), mesas, eventos e páginas de boas-vindas em um arquivo JSON.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN'],
  },
  {
    id: 'backup-export-all',
    route: '/dashboard/admin/configuracoes/backup',
    selector: 'admin-backup-export-all',
    title: 'Exportação completa',
    description:
      'Recomendado para backup geral. Inclui empresa, cardápio, funcionários e mesas em um único arquivo. Senhas e dados financeiros nunca são incluídos.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN'],
  },
];

export const midiasSteps: HelpStep[] = [
  {
    id: 'midias-header',
    route: '/dashboard/admin/configuracoes/midias',
    selector: 'admin-midias-header',
    title: 'Fotos do estabelecimento',
    description:
      'Esta tela mostra todas as imagens salvas no storage: fotos de produtos, eventos, páginas de boas-vindas e fotos de funcionários.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN'],
  },
  {
    id: 'midias-filters',
    route: '/dashboard/admin/configuracoes/midias',
    selector: 'admin-midias-filters',
    title: 'Filtrar por status',
    description:
      'Use os filtros para ver todas as fotos, apenas as que estão em uso ou apenas as órfãs (fotos sem vínculo com nenhum produto ou evento).',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN'],
  },
  {
    id: 'midias-orphans',
    route: '/dashboard/admin/configuracoes/midias',
    selector: 'admin-midias-orphans-alert',
    title: 'Arquivos órfãos',
    description:
      'Fotos órfãs são imagens que ficaram no storage mas não estão mais vinculadas a nenhum item do sistema. Você pode removê-las com segurança para liberar espaço.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN'],
  },
];
