import { render, screen } from '@testing-library/react';
import { TenantBackupPolicySummary } from './TenantBackupPolicySummary';

describe('TenantBackupPolicySummary', () => {
  it('shows persisted plan values as readable policy fields', () => {
    render(<TenantBackupPolicySummary policy={{
      frequencyHours: 360,
      retentionDays: 30,
      storageLimitGB: 1,
      recoveryPointLimit: 2,
      exportEnabled: false,
      restoreRequestEnabled: true,
    }} />);

    expect(screen.getByText('A cada 15 dias')).toBeInTheDocument();
    expect(screen.getByText('30 dias')).toBeInTheDocument();
    expect(screen.getByText('1 GB')).toBeInTheDocument();
    expect(screen.getByText('2 pontos')).toBeInTheDocument();
    expect(screen.getByText('Não permitida')).toBeInTheDocument();
    expect(screen.getByText('Permitida')).toBeInTheDocument();
  });

  it('keeps missing plan entitlements explicitly unconfigured', () => {
    render(<TenantBackupPolicySummary policy={null} />);

    expect(screen.getByText('Política de backup individual não configurada.')).toBeInTheDocument();
  });
});
