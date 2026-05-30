export type AlertSeverity = 'critical' | 'warning' | 'info';

export interface AlertPayload {
  severity: AlertSeverity;
  title: string;
  message: string;
  source: string;
  service?: string;
  actionRoute?: string;
  incidentId?: string;
  tenantId?: string;
  metadata?: Record<string, unknown>;
}
