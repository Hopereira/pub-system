import api from './api';

export type RunbookSeverity = 'P0' | 'P1' | 'P2' | 'P3';
export type RunbookCategory =
  | 'DEPLOY' | 'BACKEND' | 'FRONTEND' | 'DATABASE'
  | 'BACKUP' | 'TENANT' | 'WEBSOCKET' | 'PAYMENT' | 'INFRA';

export interface SafeCommand {
  label: string;
  command: string;
  dangerLevel: 'safe-readonly' | 'safe-action' | 'dangerous-manual-approval';
  requiresConfirmation: boolean;
}

export interface RunbookDefinition {
  slug: string;
  title: string;
  severity: RunbookSeverity;
  category: RunbookCategory;
  symptoms: string[];
  firstChecks: string[];
  recommendedActions: string[];
  safeCommands?: SafeCommand[];
  escalation: string[];
  docsPath?: string;
}

export const RUNBOOK_SEVERITY_COLORS: Record<RunbookSeverity, string> = {
  P0: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300 border border-red-300',
  P1: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300 border border-orange-300',
  P2: 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/40 dark:text-yellow-300 border border-yellow-300',
  P3: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300 border border-blue-300',
};

export const RUNBOOK_CATEGORY_LABELS: Record<RunbookCategory, string> = {
  DEPLOY: 'Deploy', BACKEND: 'Backend', FRONTEND: 'Frontend', DATABASE: 'Banco de Dados',
  BACKUP: 'Backup', TENANT: 'Tenant', WEBSOCKET: 'WebSocket', PAYMENT: 'Pagamento', INFRA: 'Infraestrutura',
};

export const DANGER_LEVEL_CONFIG: Record<SafeCommand['dangerLevel'], { label: string; className: string }> = {
  'safe-readonly': { label: 'Leitura segura', className: 'text-green-600 dark:text-green-400' },
  'safe-action': { label: 'Ação segura', className: 'text-yellow-600 dark:text-yellow-400' },
  'dangerous-manual-approval': { label: 'Requer aprovação manual', className: 'text-red-600 dark:text-red-400' },
};

const runbooksService = {
  async listRunbooks(): Promise<RunbookDefinition[]> {
    const res = await api.get<RunbookDefinition[]>('/super-admin/runbooks');
    return res.data;
  },

  async getRunbook(slug: string): Promise<RunbookDefinition> {
    const res = await api.get<RunbookDefinition>(`/super-admin/runbooks/${slug}`);
    return res.data;
  },

  async recommend(params: {
    source?: string;
    service?: string;
    severity?: string;
  }): Promise<RunbookDefinition | null> {
    const query = new URLSearchParams();
    if (params.source) query.set('source', params.source);
    if (params.service) query.set('service', params.service);
    if (params.severity) query.set('severity', params.severity);
    const res = await api.get<{ runbook: RunbookDefinition | null }>(
      `/super-admin/runbooks/recommend?${query.toString()}`,
    );
    return res.data.runbook;
  },
};

export default runbooksService;
