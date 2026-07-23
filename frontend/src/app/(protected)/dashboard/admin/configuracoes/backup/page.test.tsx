import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import BackupPage from './page';

let mockHasFeature = true;

jest.mock('@/services/tenantSettingsService', () => ({
  exportTenantData: jest.fn(),
}));

jest.mock('@/components/help/HowToUseButton', () => ({
  HowToUseButton: () => <button type="button">Ajuda</button>,
}));

jest.mock('@/components/guards/RoleGuard', () => ({
  RoleGuard: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

jest.mock('@/hooks/usePlanFeatures', () => {
  const Feature = {
    BACKUP_EXPORT: 'backup_export',
  };

  return {
    __esModule: true,
    Feature,
    FeatureGate: ({
      children,
      fallback,
    }: {
      feature: string;
      children: React.ReactNode;
      fallback?: React.ReactNode;
    }) => (mockHasFeature ? <>{children}</> : <>{fallback}</>),
  };
});

describe('Exportacao manual de dados do tenant', () => {
  beforeEach(() => {
    mockHasFeature = true;
  });

  it('descreve a capacidade como exportacao manual em JSON e mostra limitacoes', () => {
    render(<BackupPage />);

    expect(screen.getByText('Exportação de dados')).toBeInTheDocument();
    expect(screen.getByText('Exportação consolidada dos dados suportados')).toBeInTheDocument();
    expect(screen.getByText(/categorias disponíveis acima/i)).toBeInTheDocument();
    expect(screen.getByText(/exportação manual em JSON/i)).toBeInTheDocument();
    expect(screen.getAllByText(/restauração automática/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/arquivos ou objetos de storage/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/cópia periódica automática/i)).toBeInTheDocument();
  });

  it('nao exibe frases comerciais ambiguas na pagina da feature', () => {
    render(<BackupPage />);

    expect(screen.queryByText(/Backup de Dados/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/fazer backup dos seus dados/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/backup automático/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/restauração garantida/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Exportação Completa/i)).not.toBeInTheDocument();
  });

  it('usa fallback sem nome fixo de plano quando backup_export nao esta disponivel', () => {
    mockHasFeature = false;

    render(<BackupPage />);

    expect(screen.getByText(/Recurso indisponível no plano atual/i)).toBeInTheDocument();
    expect(screen.getByText(/exportação manual de dados JSON/i)).toBeInTheDocument();
    expect(screen.queryByText(/Pro ou superior/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Enterprise/i)).not.toBeInTheDocument();
  });
});
