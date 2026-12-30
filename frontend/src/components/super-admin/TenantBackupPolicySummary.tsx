import type { TenantBackupPolicy } from '@/services/superAdminBackupService';

function configuredValue(value: number | null | undefined, unit: string): string {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? `${value} ${unit}`
    : 'Não configurado';
}

function frequencyLabel(hours: number | null | undefined): string {
  if (typeof hours !== 'number' || !Number.isSafeInteger(hours) || hours <= 0) return 'Não configurado';
  if (hours % 24 === 0) {
    const days = hours / 24;
    return `A cada ${days} ${days === 1 ? 'dia' : 'dias'}`;
  }
  return `A cada ${hours} ${hours === 1 ? 'hora' : 'horas'}`;
}

function permissionLabel(value: boolean | null | undefined): string {
  if (value === true) return 'Permitida';
  if (value === false) return 'Não permitida';
  return 'Não configurada';
}

export function TenantBackupPolicySummary({ policy }: { policy: TenantBackupPolicy | null }) {
  if (!policy) return <p>Política de backup individual não configurada.</p>;

  return (
    <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      <div><dt className="inline font-medium">Frequência:</dt> <dd className="inline">{frequencyLabel(policy.frequencyHours)}</dd></div>
      <div><dt className="inline font-medium">Retenção:</dt> <dd className="inline">{configuredValue(policy.retentionDays, 'dias')}</dd></div>
      <div><dt className="inline font-medium">Armazenamento:</dt> <dd className="inline">{configuredValue(policy.storageLimitGB, 'GB')}</dd></div>
      <div><dt className="inline font-medium">Recovery points:</dt> <dd className="inline">{configuredValue(policy.recoveryPointLimit, 'pontos')}</dd></div>
      <div><dt className="inline font-medium">Exportação JSON:</dt> <dd className="inline">{permissionLabel(policy.exportEnabled)}</dd></div>
      <div><dt className="inline font-medium">Solicitação de restore:</dt> <dd className="inline">{permissionLabel(policy.restoreRequestEnabled)}</dd></div>
    </dl>
  );
}
