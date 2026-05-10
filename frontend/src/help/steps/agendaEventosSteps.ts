import type { HelpStep } from '@/components/help/GuidedHelpContext';

export const agendaEventosSteps: HelpStep[] = [
  // ── Lista principal (/dashboard/admin/agenda-eventos) ──────────────────────
  {
    id: 'agenda-eventos-lista',
    route: '/dashboard/admin/agenda-eventos',
    selector: 'agenda-eventos-lista',
    title: 'Agenda de Eventos',
    description:
      'Aqui você cria e gerencia a programação do estabelecimento, como festas, shows, promoções e eventos com entrada.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'agenda-eventos-adicionar',
    route: '/dashboard/admin/agenda-eventos',
    selector: 'agenda-eventos-adicionar',
    title: 'Adicionar novo evento',
    description:
      'Use este botão para cadastrar um novo evento na agenda do estabelecimento.',
    position: 'left',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'agenda-eventos-imagem',
    route: '/dashboard/admin/agenda-eventos',
    selector: 'agenda-eventos-imagem',
    title: 'Imagem do evento',
    description:
      'A imagem ajuda a identificar o evento e pode ser usada na divulgação para os clientes.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'agenda-eventos-data',
    route: '/dashboard/admin/agenda-eventos',
    selector: 'agenda-eventos-data',
    title: 'Data e horário',
    description:
      'Confira quando o evento acontecerá. Essas informações aparecem para controle interno e divulgação.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'agenda-eventos-valor',
    route: '/dashboard/admin/agenda-eventos',
    selector: 'agenda-eventos-valor',
    title: 'Valor da entrada',
    description:
      'Mostra o valor cobrado por pessoa. Use zero quando a entrada for gratuita.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'agenda-eventos-status',
    route: '/dashboard/admin/agenda-eventos',
    selector: 'agenda-eventos-status',
    title: 'Status do evento',
    description:
      'Ative ou desative o evento conforme ele deve aparecer para uso ou divulgação.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'agenda-eventos-acoes',
    route: '/dashboard/admin/agenda-eventos',
    selector: 'agenda-eventos-acoes',
    title: 'Menu de ações',
    description:
      'Clique nos três pontinhos para ver opções como QR Code, editar dados, enviar imagem ou excluir o evento.',
    position: 'left',
    priority: 'P2',
    roles: ['ADMIN', 'GERENTE'],
  },
  // ── Itens do dropdown (só presentes quando menu aberto) ────────────────────
  {
    id: 'agenda-eventos-acao-qr',
    route: '/dashboard/admin/agenda-eventos',
    selector: 'agenda-eventos-acao-qr',
    title: 'Ver QR Code',
    description:
      'Use esta opção para gerar um QR Code de entrada do evento para os clientes.',
    position: 'right',
    priority: 'P2',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'agenda-eventos-acao-editar',
    route: '/dashboard/admin/agenda-eventos',
    selector: 'agenda-eventos-acao-editar',
    title: 'Editar dados',
    description:
      'Use esta opção para alterar título, descrição, data, horário, valor ou configurações do evento.',
    position: 'right',
    priority: 'P2',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'agenda-eventos-acao-upload',
    route: '/dashboard/admin/agenda-eventos',
    selector: 'agenda-eventos-acao-upload',
    title: 'Enviar imagem',
    description:
      'Use esta opção para adicionar ou trocar a imagem de divulgação do evento.',
    position: 'right',
    priority: 'P2',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'agenda-eventos-acao-excluir',
    route: '/dashboard/admin/agenda-eventos',
    selector: 'agenda-eventos-acao-excluir',
    title: 'Excluir evento',
    description:
      'Exclua apenas eventos que não serão mais usados. Essa ação deve ser feita com cuidado.',
    position: 'right',
    priority: 'P2',
    roles: ['ADMIN', 'GERENTE'],
  },
  // ── Modal QR Code (só presente quando modal aberto) ────────────────────────
  {
    id: 'agenda-eventos-qr-modal',
    route: '/dashboard/admin/agenda-eventos',
    selector: 'agenda-eventos-qr-modal',
    title: 'QR Code do evento',
    description:
      'Este QR Code leva o cliente para a página de entrada do evento. Ele pode ser impresso ou compartilhado.',
    position: 'bottom',
    priority: 'P2',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'agenda-eventos-qr-imprimir',
    route: '/dashboard/admin/agenda-eventos',
    selector: 'agenda-eventos-qr-imprimir',
    title: 'Imprimir QR Code',
    description:
      'Use este botão para imprimir o QR Code e colocar em locais visíveis do estabelecimento.',
    position: 'top',
    priority: 'P2',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'agenda-eventos-qr-baixar',
    route: '/dashboard/admin/agenda-eventos',
    selector: 'agenda-eventos-qr-baixar',
    title: 'Baixar QR Code',
    description:
      'Use este botão para baixar o QR Code e divulgar em redes sociais, cartazes ou materiais do evento.',
    position: 'top',
    priority: 'P2',
    roles: ['ADMIN', 'GERENTE'],
  },
  // ── Formulário de criação (/dashboard/admin/agenda-eventos/novo) ───────────
  {
    id: 'agenda-eventos-form',
    route: '/dashboard/admin/agenda-eventos/novo',
    selector: 'agenda-eventos-form',
    title: 'Criar novo evento',
    description:
      'Preencha os dados principais para adicionar um evento à agenda do estabelecimento.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'agenda-eventos-form-titulo',
    route: '/dashboard/admin/agenda-eventos/novo',
    selector: 'agenda-eventos-form-titulo',
    title: 'Título do evento',
    description:
      'Informe um nome claro para o evento, como festa, show, promoção ou noite temática.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'agenda-eventos-form-descricao',
    route: '/dashboard/admin/agenda-eventos/novo',
    selector: 'agenda-eventos-form-descricao',
    title: 'Descrição',
    description:
      'Use este campo para explicar o que acontecerá no evento e orientar a equipe ou os clientes.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'agenda-eventos-form-tema',
    route: '/dashboard/admin/agenda-eventos/novo',
    selector: 'agenda-eventos-form-tema',
    title: 'Página de boas-vindas',
    description:
      'Você pode vincular uma página de boas-vindas para personalizar a experiência de entrada do evento.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'agenda-eventos-form-data',
    route: '/dashboard/admin/agenda-eventos/novo',
    selector: 'agenda-eventos-form-data',
    title: 'Data do evento',
    description:
      'Escolha o dia em que o evento acontecerá.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'agenda-eventos-form-hora',
    route: '/dashboard/admin/agenda-eventos/novo',
    selector: 'agenda-eventos-form-hora',
    title: 'Hora e minuto',
    description:
      'Defina o horário de início do evento para organizar a programação.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'agenda-eventos-form-valor',
    route: '/dashboard/admin/agenda-eventos/novo',
    selector: 'agenda-eventos-form-valor',
    title: 'Valor da entrada',
    description:
      'Informe o valor cobrado por pessoa. Deixe zero para evento gratuito.',
    position: 'top',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'agenda-eventos-form-criar',
    route: '/dashboard/admin/agenda-eventos/novo',
    selector: 'agenda-eventos-form-criar',
    title: 'Criar evento',
    description:
      'Depois de conferir os dados, clique aqui para salvar o evento na agenda.',
    position: 'top',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
];
