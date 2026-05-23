import axios from 'axios';

const baseURL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';

export type PublicOverallStatus = 'operational' | 'degraded' | 'partial_outage' | 'major_outage';
export type PublicComponentStatus = 'operational' | 'degraded' | 'partial_outage' | 'major_outage';

export interface PublicComponent {
  key: string;
  name: string;
  status: PublicComponentStatus;
}

export interface PublicIncidentItem {
  id: string;
  publicTitle: string;
  publicMessage: string | null;
  publicStatus: string | null;
  severity: string;
  service: string;
  publicStartedAt: string;
  publicResolvedAt: string | null;
}

export interface PublicStatusResponse {
  overallStatus: PublicOverallStatus;
  message: string;
  lastUpdatedAt: string;
  components: PublicComponent[];
  activeIncidents: PublicIncidentItem[];
  recentIncidents: PublicIncidentItem[];
}

export async function getPublicStatus(): Promise<PublicStatusResponse> {
  const { data } = await axios.get<PublicStatusResponse>(`${baseURL}/public/status`, {
    timeout: 8000,
  });
  return data;
}

export const STATUS_CONFIG: Record<PublicOverallStatus, { label: string; color: string; bg: string; dot: string }> = {
  operational: {
    label: 'Todos os sistemas operacionais',
    color: 'text-green-700 dark:text-green-400',
    bg: 'bg-green-50 border-green-200 dark:bg-green-950/40 dark:border-green-800',
    dot: 'bg-green-500',
  },
  degraded: {
    label: 'Degradação parcial detectada',
    color: 'text-yellow-700 dark:text-yellow-400',
    bg: 'bg-yellow-50 border-yellow-200 dark:bg-yellow-950/40 dark:border-yellow-800',
    dot: 'bg-yellow-400',
  },
  partial_outage: {
    label: 'Instabilidade parcial em andamento',
    color: 'text-orange-700 dark:text-orange-400',
    bg: 'bg-orange-50 border-orange-200 dark:bg-orange-950/40 dark:border-orange-800',
    dot: 'bg-orange-500',
  },
  major_outage: {
    label: 'Incidente ativo em andamento',
    color: 'text-red-700 dark:text-red-400',
    bg: 'bg-red-50 border-red-200 dark:bg-red-950/40 dark:border-red-800',
    dot: 'bg-red-500',
  },
};

export const COMPONENT_STATUS_CONFIG: Record<PublicComponentStatus, { label: string; color: string; dot: string }> = {
  operational: { label: 'Operacional', color: 'text-green-600 dark:text-green-400', dot: 'bg-green-500' },
  degraded: { label: 'Instável', color: 'text-yellow-600 dark:text-yellow-400', dot: 'bg-yellow-400' },
  partial_outage: { label: 'Interrupção parcial', color: 'text-orange-600 dark:text-orange-400', dot: 'bg-orange-500' },
  major_outage: { label: 'Indisponível', color: 'text-red-600 dark:text-red-400', dot: 'bg-red-500' },
};

export const PUBLIC_INCIDENT_STATUS_LABELS: Record<string, string> = {
  investigating: 'Investigando',
  identified: 'Causa identificada',
  monitoring: 'Monitorando',
  resolved: 'Resolvido',
};
