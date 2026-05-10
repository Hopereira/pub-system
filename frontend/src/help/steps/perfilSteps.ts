import type { HelpStep } from '@/components/help/GuidedHelpContext';

export const perfilSteps: HelpStep[] = [
  {
    id: 'perfil-info-pessoais',
    route: '/dashboard/perfil',
    selector: 'perfil-info-pessoais',
    title: 'Informações pessoais',
    description:
      'Aqui você vê seus dados principais: nome, cargo, e-mail, telefone e endereço. Use o botão Editar para atualizar telefone e endereço.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'perfil-status-turno',
    route: '/dashboard/perfil',
    selector: 'perfil-status-turno',
    title: 'Status do turno',
    description:
      'Acompanhe aqui se você tem um turno ativo. Funcionários precisam fazer check-in para registrar o início do trabalho.',
    position: 'bottom',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'perfil-alterar-senha',
    route: '/dashboard/perfil',
    selector: 'perfil-alterar-senha',
    title: 'Alterar senha',
    description:
      'Use esta área para trocar sua senha de acesso. Em contas de demonstração esta opção fica desabilitada.',
    position: 'top',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
  {
    id: 'perfil-sair',
    route: '/dashboard/perfil',
    selector: 'perfil-sair',
    title: 'Sair do sistema',
    description:
      'Clique aqui para encerrar sua sessão com segurança e voltar para a tela de login.',
    position: 'top',
    priority: 'P1',
    roles: ['ADMIN', 'GERENTE'],
  },
];
