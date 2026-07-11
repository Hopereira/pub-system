import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Sidebar } from './Sidebar';

let mockCargo = 'ADMIN';
let mockFeatures = new Set<string>();
let mockCurrentPlan = 'CUSTOM';

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'admin-1', cargo: mockCargo, empresaId: 'empresa-1' },
  }),
}));

jest.mock('@/context/TurnoContext', () => ({
  useTurno: () => ({ temCheckIn: true }),
}));

jest.mock('next/navigation', () => ({
  usePathname: () => '/caixa',
}));

jest.mock('@/services/ambienteService', () => ({
  getAmbientes: jest.fn(() => new Promise(() => {})),
}));

jest.mock('@/services/supportService', () => ({
  countUnreadNotifications: jest.fn().mockResolvedValue(0),
}));

jest.mock('@/hooks/usePlanFeatures', () => {
  const Feature = {
    ANALYTICS: 'analytics',
    CAIXA_AVANCADO: 'caixa_avancado',
    PONTOS_ENTREGA: 'pontos_entrega',
    EVENTOS: 'eventos',
    CARDAPIO_DIGITAL: 'cardapio_digital',
    SLUG_URL: 'slug_url',
    BACKUP_EXPORT: 'backup_export',
    MEDIA_MANAGER: 'media_manager',
  };

  return {
    __esModule: true,
    Feature,
    usePlanFeatures: () => ({
      hasFeature: (feature: string) => mockFeatures.has(feature),
      loading: false,
      currentPlan: mockCurrentPlan,
    }),
  };
});

describe('Sidebar caixa_avancado', () => {
  beforeEach(() => {
    mockCargo = 'ADMIN';
    mockFeatures = new Set<string>();
    mockCurrentPlan = 'CUSTOM';
    jest.clearAllMocks();
  });

  it('mantem caixa operacional visivel e esconde gestao sem caixa_avancado', () => {
    render(<Sidebar />);

    expect(screen.getByText('Área do Caixa')).toBeInTheDocument();
    expect(screen.getByText('Terminal de Caixa')).toBeInTheDocument();
    expect(screen.queryByText('Gestão de Caixas')).not.toBeInTheDocument();
  });

  it('mostra gestao de caixas quando tenant tem caixa_avancado', () => {
    mockFeatures = new Set<string>(['caixa_avancado']);

    render(<Sidebar />);

    expect(screen.getByText('Área do Caixa')).toBeInTheDocument();
    expect(screen.getByText('Gestão de Caixas')).toBeInTheDocument();
  });
});

describe('Sidebar backup_export dinamico', () => {
  beforeEach(() => {
    mockCargo = 'ADMIN';
    mockFeatures = new Set<string>();
    mockCurrentPlan = 'CUSTOM';
    jest.clearAllMocks();
  });

  it('bloqueia exportacao de dados quando a feature nao esta no plano, mesmo para nome Enterprise', () => {
    mockCurrentPlan = 'ENTERPRISE';

    render(<Sidebar />);

    expect(screen.getByText('Exportação de dados')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /exportação de dados/i })).not.toBeInTheDocument();
  });

  it('mostra link de exportacao para plano customizado quando backup_export esta presente', () => {
    mockFeatures = new Set<string>(['backup_export']);

    render(<Sidebar />);

    expect(screen.getByRole('link', { name: /exportação de dados/i })).toHaveAttribute(
      'href',
      '/dashboard/admin/configuracoes/backup',
    );
  });
});
