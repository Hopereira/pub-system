import api from './api';

// ─── Types ────────────────────────────────────────────────────────────────────

export type BackupStatus = 'ok' | 'warning' | 'critical' | 'invalid' | 'missing' | 'deleted' | 'protected' | 'unavailable' | 'unknown';
export type BackupOrigin = 'automatic' | 'manual' | 'imported';
export type IntegrityStatus = 'unknown' | 'not_checked' | 'valid' | 'invalid' | 'empty' | 'unreadable';
export type RestoreTestStatus = 'not_configured' | 'not_tested' | 'passed' | 'failed' | 'running' | 'disabled' | 'skipped';

export interface LastBackupSummary {
  fileName: string;
  fileSizeBytes: number | null;
  lastModifiedAt: string | null;
  ageHours: number | null;
  isEmpty: boolean;
  isRecent: boolean;
  isReadable: boolean;
  integrityStatus: IntegrityStatus;
  restoreTestStatus: RestoreTestStatus;
  checksumSha256: string | null;
}

export interface BackupScanSummary {
  totalFiles: number;
  validFiles: number;
  oldFiles: number;
  emptyFiles: number;
  unreadableFiles: number;
}

export interface BackupCurrentStatus {
  status: BackupStatus;
  checkedAt: string;
  backupDir: string;
  maxAgeHours: number;
  lastBackup: LastBackupSummary | null;
  summary: BackupScanSummary;
  warnings: string[];
}

export interface BackupRecord {
  id: string;
  fileName: string;
  relativePath: string;
  fileSizeBytes: number | null;
  extension: string | null;
  backupType: string;
  origin: BackupOrigin;
  status: BackupStatus;
  statusReason: string | null;
  detectedAt: string;
  lastModifiedAt: string | null;
  ageHours: number | null;
  checksumSha256: string | null;
  existsPhysically: boolean;
  isProtected: boolean;
  protectedReason: string | null;
  integrityStatus: IntegrityStatus;
  restoreTestStatus: RestoreTestStatus;
  lastRestoreTestAt: string | null;
  lastValidationAt: string | null;
  deletedAt: string | null;
  canDelete: boolean;
  cannotDeleteReason: string | null;
  events?: BackupValidationEvent[];
}

export interface BackupValidationEvent {
  id: string;
  backupRecordId: string | null;
  eventType: string;
  status: string;
  message: string | null;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export interface BackupRecordFilters {
  status?: BackupStatus;
  integrityStatus?: IntegrityStatus;
  search?: string;
  page?: number;
  limit?: number;
}

export interface BackupEventFilters {
  backupRecordId?: string;
  eventType?: string;
  page?: number;
  limit?: number;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

export interface ScanResult {
  scanned: number;
  created: number;
  updated: number;
  missing: number;
  skipped: number;
  status: BackupStatus;
}

export interface CleanupPolicy {
  olderThanDays: number;
  keepLast: number;
  includeWarning: boolean;
  includeCritical: boolean;
  maxDeletes?: number;
}

export interface CleanupPreview {
  candidatos: BackupRecord[];
  quantidade: number;
  espacoLiberavelBytes: number;
  bloqueados: Array<{ id: string; fileName: string; reason: string }>;
  protegidos: Array<{ id: string; fileName: string; reason: string }>;
  backupMaisRecentePreservado: boolean;
}

export interface CleanupResult {
  deleted: Array<{ id: string; fileName: string; fileSizeBytes: number }>;
  failed: Array<{ id: string; fileName: string; reason: string }>;
  skipped: Array<{ id: string; fileName: string; reason: string }>;
  espacoLiberadoBytes: number;
}

export interface CreateBackupResult {
  fileName: string;
  fileSizeBytes: number;
  durationMs: number;
}

export interface ValidationResult {
  id: string;
  fileName: string;
  status: BackupStatus;
  integrityStatus: 'valid' | 'invalid' | 'unknown';
  statusReason: string | null;
  validationMessage: string;
  checksumSha256: string | null;
  validatedAt: string;
  details: string[];
}

export interface RestoreTestResult {
  status: RestoreTestStatus;
  restoreStatus: 'unknown' | 'not_run' | 'passed' | 'failed';
  cleanupStatus: 'unknown' | 'not_run' | 'passed' | 'failed';
  backupFileName: string | null;
  backupSizeBytes: number | null;
  startedAt: string | null;
  finishedAt: string | null;
  durationMs: number | null;
  safeErrorMessage: string | null;
  sanityCounts: Record<string, number> | null;
}

export interface TenantBackupPolicy {
  frequencyHours?: number | null;
  retentionDays?: number | null;
  storageLimitGB?: number | null;
  recoveryPointLimit?: number | null;
  exportEnabled?: boolean | null;
  restoreRequestEnabled?: boolean | null;
}

// ─── Label configs ────────────────────────────────────────────────────────────

export const BACKUP_STATUS_CONFIG: Record<BackupStatus, { label: string; className: string }> = {
  ok:          { label: 'OK',          className: 'text-green-700 bg-green-100 dark:bg-green-900/30 dark:text-green-300' },
  warning:     { label: 'Atenção',     className: 'text-yellow-700 bg-yellow-100 dark:bg-yellow-900/30 dark:text-yellow-300' },
  critical:    { label: 'Crítico',     className: 'text-red-700 bg-red-100 dark:bg-red-900/30 dark:text-red-300' },
  invalid:     { label: 'Inválido',     className: 'text-red-700 bg-red-100 dark:bg-red-900/30 dark:text-red-300' },
  missing:     { label: 'Ausente',      className: 'text-red-700 bg-red-100 dark:bg-red-900/30 dark:text-red-300' },
  deleted:     { label: 'Excluído',     className: 'text-gray-500 bg-gray-100 dark:bg-gray-700 dark:text-gray-400' },
  protected:   { label: 'Protegido',    className: 'text-blue-700 bg-blue-100 dark:bg-blue-900/30 dark:text-blue-300' },
  unavailable: { label: 'Indisponível',className: 'text-gray-700 bg-gray-100 dark:bg-gray-700 dark:text-gray-300' },
  unknown:     { label: 'Desconhecido',className: 'text-gray-500 bg-gray-100 dark:bg-gray-700 dark:text-gray-400' },
};

export const INTEGRITY_STATUS_CONFIG: Record<IntegrityStatus, { label: string; className: string }> = {
  unknown:     { label: 'Desconhecido', className: 'text-gray-500 bg-gray-100' },
  not_checked: { label: 'Não verificado', className: 'text-gray-500 bg-gray-100' },
  valid:       { label: 'Válido',       className: 'text-green-700 bg-green-100' },
  invalid:     { label: 'Inválido',     className: 'text-red-700 bg-red-100' },
  empty:       { label: 'Vazio',        className: 'text-orange-700 bg-orange-100' },
  unreadable:  { label: 'Ilegível',     className: 'text-red-700 bg-red-100' },
};

export const RESTORE_TEST_STATUS_CONFIG: Record<RestoreTestStatus, { label: string; className: string }> = {
  not_configured: { label: 'Não configurado', className: 'text-gray-500 bg-gray-100' },
  not_tested:     { label: 'Não testado',     className: 'text-yellow-600 bg-yellow-50' },
  passed:         { label: 'Passou ✓',        className: 'text-green-700 bg-green-100' },
  failed:         { label: 'Falhou',          className: 'text-red-700 bg-red-100' },
  running:        { label: 'Rodando...',      className: 'text-blue-700 bg-blue-100' },
  disabled:       { label: 'Desabilitado',    className: 'text-gray-400 bg-gray-100' },
  skipped:        { label: 'Ignorado',        className: 'text-yellow-600 bg-yellow-50' },
};

// ─── Service ──────────────────────────────────────────────────────────────────

const superAdminBackupService = {
  async getTenantBackupOverview(tenantId: string): Promise<{
    tenantId: string;
    plan: { code: string; name: string; backupPolicy: TenantBackupPolicy | null } | null;
    recoveryPoints: Array<{ id: string; state: string; createdAt: string; completedAt: string | null; sizeBytes: string; objectCount: number; manifestSha256: string; metadataSha256: string | null; schemaVersion: string; registryVersion: string }>;
    storage: { usedBytes: string; readyRecoveryPoints: number; quotaBytes: number | null };
    scheduler: { status: string; lastAttemptAt: string | null; nextScheduledAt: string | null; completedAt: string | null; lastErrorCode: string | null };
    restoreRequests: { status: string; items: Array<{ id: string; recoveryPointId: string; reason: string; status: string; statusActorId: string | null; statusChangedAt: string | null; result: { code?: string; message?: string } | null; history: Array<Record<string, unknown>>; createdAt: string; updatedAt: string }> };
  }> {
    const { data } = await api.get(`/super-admin/tenants/${encodeURIComponent(tenantId)}/backups/overview`);
    return data;
  },

  async getBackupStatus(): Promise<BackupCurrentStatus> {
    const { data } = await api.get('/super-admin/backups/status');
    return data;
  },

  async listBackupRecords(filters: BackupRecordFilters = {}): Promise<PaginatedResult<BackupRecord>> {
    const params = new URLSearchParams();
    if (filters.status)          params.set('status', filters.status);
    if (filters.integrityStatus) params.set('integrityStatus', filters.integrityStatus);
    if (filters.search)          params.set('search', filters.search);
    if (filters.page)            params.set('page', String(filters.page));
    if (filters.limit)           params.set('limit', String(filters.limit));
    const { data } = await api.get(`/super-admin/backups/records?${params.toString()}`);
    return data;
  },

  async getBackupRecord(id: string): Promise<BackupRecord> {
    const { data } = await api.get(`/super-admin/backups/records/${id}`);
    return data;
  },

  async createBackup(): Promise<CreateBackupResult> {
    const { data } = await api.post('/super-admin/backups/create');
    return data;
  },

  async scanBackups(): Promise<ScanResult> {
    const { data } = await api.post('/super-admin/backups/scan');
    return data;
  },

  async deleteBackup(id: string, reason: string): Promise<{ id: string; fileName: string; fileSizeBytes: number }> {
    const { data } = await api.delete(`/super-admin/backups/${id}`, {
      data: { reason, confirmText: 'EXCLUIR BACKUP' },
    });
    return data;
  },

  async previewCleanup(policy: CleanupPolicy): Promise<CleanupPreview> {
    const { data } = await api.post('/super-admin/backups/cleanup/preview', policy);
    return data;
  },

  async executeCleanup(policy: CleanupPolicy, reason: string, includeCriticalConfirmation?: string): Promise<CleanupResult> {
    const { data } = await api.post('/super-admin/backups/cleanup/execute', {
      ...policy,
      reason,
      confirmText: 'EXECUTAR LIMPEZA DE BACKUPS',
      confirmCriticalText: includeCriticalConfirmation,
    });
    return data;
  },

  async validateBackupRecord(id: string): Promise<ValidationResult> {
    const { data } = await api.post(`/super-admin/backups/records/${id}/validate`);
    return data;
  },

  async listBackupEvents(filters: BackupEventFilters = {}): Promise<PaginatedResult<BackupValidationEvent>> {
    const params = new URLSearchParams();
    if (filters.backupRecordId) params.set('backupRecordId', filters.backupRecordId);
    if (filters.eventType)      params.set('eventType', filters.eventType);
    if (filters.page)           params.set('page', String(filters.page));
    if (filters.limit)          params.set('limit', String(filters.limit));
    const { data } = await api.get(`/super-admin/backups/events?${params.toString()}`);
    return data;
  },

  async getRestoreTestStatus(): Promise<RestoreTestResult> {
    const { data } = await api.get('/super-admin/backups/restore-test/status');
    return data;
  },

  async runRestoreTest(): Promise<RestoreTestResult> {
    const { data } = await api.post('/super-admin/backups/restore-test/run');
    return data;
  },

  async listRestoreTestEvents(filters: BackupEventFilters = {}): Promise<PaginatedResult<BackupValidationEvent>> {
    const params = new URLSearchParams();
    if (filters.page)  params.set('page', String(filters.page));
    if (filters.limit) params.set('limit', String(filters.limit));
    const { data } = await api.get(`/super-admin/backups/restore-test/events?${params.toString()}`);
    return data;
  },
};

export default superAdminBackupService;
