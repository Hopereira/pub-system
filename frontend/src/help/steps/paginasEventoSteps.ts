import type { HelpStep } from '@/components/help/GuidedHelpContext';

export const paginasEventoSteps: HelpStep[] = [
  {
    id: 'paginas-evento-lista',
    route: '/dashboard/admin/paginas-evento',
    selector: 'paginas-evento-lista',
    title: 'Páginas de Boas-Vindas',
    description:
      'Aqui você gerencia páginas públicas para receber clientes, divulgar eventos ou criar experiências personalizadas para o seu estabelecimento.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'paginas-evento-adicionar',
    route: '/dashboard/admin/paginas-evento',
    selector: 'paginas-evento-adicionar',
    title: 'Adicionar nova página',
    description:
      'Use este botão para criar uma nova página de boas-vindas com título, cores, fonte e visual personalizado.',
    position: 'left',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'paginas-evento-status',
    route: '/dashboard/admin/paginas-evento',
    selector: 'paginas-evento-status',
    title: 'Status da página',
    description:
      'O status mostra se a página está ativa e disponível para ser acessada pelos clientes.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'paginas-evento-acoes',
    route: '/dashboard/admin/paginas-evento',
    selector: 'paginas-evento-acoes',
    title: 'Menu de ações',
    description:
      'Clique nos três pontinhos para ver opções como gerar QR Code, editar o título, enviar mídia ou excluir a página.',
    position: 'left',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  // Steps do modal de criação (só funcionam com o modal aberto)
  {
    id: 'paginas-evento-modal-criar',
    route: '/dashboard/admin/paginas-evento',
    selector: 'paginas-evento-modal-criar',
    title: 'Criar nova página',
    description:
      'Neste painel você configura as informações e o visual da nova página de boas-vindas para o seu estabelecimento.',
    position: 'bottom',
    priority: 'P2',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'paginas-evento-modal-tabs',
    route: '/dashboard/admin/paginas-evento',
    selector: 'paginas-evento-modal-tabs',
    title: 'Editar e visualizar',
    description:
      'Use a aba Editar para configurar a página e a aba Preview para conferir como ela ficará para os clientes antes de criar.',
    position: 'bottom',
    priority: 'P2',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'paginas-evento-titulo',
    route: '/dashboard/admin/paginas-evento',
    selector: 'paginas-evento-titulo',
    title: 'Título da página',
    description:
      'Defina o nome que será exibido para os clientes ao acessar a página de boas-vindas do evento ou estabelecimento.',
    position: 'bottom',
    priority: 'P2',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'paginas-evento-personalizacao',
    route: '/dashboard/admin/paginas-evento',
    selector: 'paginas-evento-personalizacao',
    title: 'Personalização visual',
    description:
      'Escolha cor, fonte e tamanho do título para combinar a página com a identidade visual do seu estabelecimento.',
    position: 'top',
    priority: 'P2',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'paginas-evento-criar-confirmar',
    route: '/dashboard/admin/paginas-evento',
    selector: 'paginas-evento-criar-confirmar',
    title: 'Salvar a página',
    description:
      'Após revisar as informações e o preview, clique aqui para criar ou salvar as alterações da página.',
    position: 'top',
    priority: 'P2',
    roles: ['ADMIN', 'GERENTE'],
  },
  // Steps do modal QR Code (só funcionam com o modal aberto)
  {
    id: 'paginas-evento-qr-modal',
    route: '/dashboard/admin/paginas-evento',
    selector: 'paginas-evento-qr-modal',
    title: 'QR Code da página',
    description:
      'Este QR Code pode ser impresso ou compartilhado para que os clientes acessem a página de boas-vindas rapidamente.',
    position: 'bottom',
    priority: 'P2',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'paginas-evento-qr-baixar',
    route: '/dashboard/admin/paginas-evento',
    selector: 'paginas-evento-qr-baixar',
    title: 'Baixar QR Code',
    description:
      'Use este botão para baixar o QR Code em formato de imagem e imprimir ou divulgar no seu estabelecimento.',
    position: 'top',
    priority: 'P2',
    roles: ['ADMIN', 'GERENTE'],
  },
];
