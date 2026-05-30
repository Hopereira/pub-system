import { Injectable, Optional } from '@nestjs/common';
import { EmailService } from '../../common/email/email.service';
import { LoggerService } from '../../common/logger/logger.service';
import { AlertPayload } from './dto/alert-payload.dto';
import { sanitize, formatExternalMessage } from './alert-sanitizer';

@Injectable()
export class AlertingService {
  private readonly enabled: boolean;
  private readonly telegramEnabled: boolean;
  private readonly telegramBotToken: string | null;
  private readonly telegramChatId: string | null;
  private readonly emailEnabled: boolean;
  private readonly emailTo: string | null;
  private readonly webhookEnabled: boolean;
  private readonly webhookUrl: string | null;
  private readonly webhookSecret: string | null;
  private readonly sendInfo: boolean;

  constructor(
    private readonly logger: LoggerService,
    @Optional() private readonly emailService?: EmailService,
  ) {
    this.enabled = process.env.ALERTING_ENABLED === 'true';
    this.telegramEnabled = process.env.ALERTING_TELEGRAM_ENABLED === 'true';
    this.telegramBotToken = process.env.ALERTING_TELEGRAM_BOT_TOKEN ?? null;
    this.telegramChatId = process.env.ALERTING_TELEGRAM_CHAT_ID ?? null;
    this.emailEnabled = process.env.ALERTING_EMAIL_ENABLED === 'true';
    this.emailTo = process.env.ALERTING_EMAIL_TO ?? null;
    this.webhookEnabled = process.env.ALERTING_WEBHOOK_ENABLED === 'true';
    this.webhookUrl = process.env.ALERTING_WEBHOOK_URL ?? null;
    this.webhookSecret = process.env.ALERTING_WEBHOOK_SECRET ?? null;
    this.sendInfo = process.env.ALERTING_SEND_INFO === 'true';
  }

  /**
   * Envia alerta para todos os canais habilitados.
   * Best-effort: nunca lança exceção.
   */
  async send(alert: AlertPayload): Promise<void> {
    if (!this.enabled) {
      this.logger.debug(`[Alerting] ALERTING_ENABLED=false — ignorando alerta: ${alert.title}`, 'AlertingService');
      return;
    }

    if (alert.severity === 'info' && !this.sendInfo) {
      this.logger.debug(`[Alerting] Ignorando alerta info (ALERTING_SEND_INFO=false): ${alert.title}`, 'AlertingService');
      return;
    }

    await Promise.allSettled([
      this.sendTelegram(alert),
      this.sendEmail(alert),
      this.sendWebhook(alert),
    ]);
  }

  async sendTelegram(alert: AlertPayload): Promise<void> {
    if (!this.telegramEnabled) return;
    if (!this.telegramBotToken || !this.telegramChatId) {
      this.logger.debug('[Alerting] Telegram habilitado mas TOKEN/CHAT_ID não configurados — ignorando', 'AlertingService');
      return;
    }

    try {
      const text = formatExternalMessage({
        severity: alert.severity,
        title: alert.title,
        message: alert.message,
        source: alert.source,
        actionRoute: alert.actionRoute,
      });

      const url = `https://api.telegram.org/bot${this.telegramBotToken}/sendMessage`;
      const body = JSON.stringify({ chat_id: this.telegramChatId, text, parse_mode: 'HTML' });

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);

      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          signal: controller.signal,
        });
        if (!res.ok) {
          this.logger.warn(`[Alerting] Telegram retornou ${res.status} — alerta não enviado`, 'AlertingService');
        } else {
          this.logger.log(`[Alerting] Telegram enviado: ${sanitize(alert.title)}`, 'AlertingService');
        }
      } finally {
        clearTimeout(timeout);
      }
    } catch (e: any) {
      this.logger.warn(`[Alerting] Falha ao enviar Telegram (non-blocking): ${e?.message ?? 'unknown'}`, 'AlertingService');
    }
  }

  async sendEmail(alert: AlertPayload): Promise<void> {
    if (!this.emailEnabled) return;
    if (!this.emailTo) {
      this.logger.debug('[Alerting] E-mail habilitado mas ALERTING_EMAIL_TO não configurado — ignorando', 'AlertingService');
      return;
    }
    if (!this.emailService) {
      this.logger.debug('[Alerting] EmailService não disponível — ignorando canal e-mail', 'AlertingService');
      return;
    }

    try {
      const bodyText = formatExternalMessage({
        severity: alert.severity,
        title: alert.title,
        message: alert.message,
        source: alert.source,
        actionRoute: alert.actionRoute,
      });

      const icon = alert.severity === 'critical' ? '🚨' : alert.severity === 'warning' ? '⚠️' : 'ℹ️';
      const safeTitle = sanitize(alert.title);
      const safeMessage = sanitize(alert.message);

      const html = `
<div style="font-family: -apple-system, sans-serif; max-width: 520px; margin: 0 auto; padding: 16px; background: #f9fafb; border-radius: 8px;">
  <h2 style="margin: 0 0 8px;">${icon} Pub System — ${alert.severity.toUpperCase()}</h2>
  <p style="margin: 0 0 8px; font-weight: bold;">${safeTitle}</p>
  <p style="margin: 0 0 8px; color: #4b5563;">${safeMessage}</p>
  <p style="margin: 0; color: #9ca3af; font-size: 12px;">Origem: ${alert.source}${alert.actionRoute ? ` · Ação: ${alert.actionRoute}` : ''}</p>
</div>`;

      await this.emailService.send({
        to: this.emailTo,
        subject: `${icon} [${alert.severity.toUpperCase()}] ${safeTitle}`,
        html,
        text: bodyText,
      });

      this.logger.log(`[Alerting] E-mail enviado: ${safeTitle}`, 'AlertingService');
    } catch (e: any) {
      this.logger.warn(`[Alerting] Falha ao enviar e-mail (non-blocking): ${e?.message ?? 'unknown'}`, 'AlertingService');
    }
  }

  async sendWebhook(alert: AlertPayload): Promise<void> {
    if (!this.webhookEnabled) return;
    if (!this.webhookUrl) {
      this.logger.debug('[Alerting] Webhook habilitado mas ALERTING_WEBHOOK_URL não configurado — ignorando', 'AlertingService');
      return;
    }

    try {
      const payload = {
        severity: alert.severity,
        title: sanitize(alert.title),
        message: sanitize(alert.message),
        source: alert.source,
        service: alert.service ?? null,
        actionRoute: alert.actionRoute ?? null,
        incidentId: alert.incidentId ?? null,
        sentAt: new Date().toISOString(),
      };

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (this.webhookSecret) {
        headers['X-Alerting-Secret'] = this.webhookSecret;
      }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 6000);

      try {
        const res = await fetch(this.webhookUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        if (!res.ok) {
          this.logger.warn(`[Alerting] Webhook retornou ${res.status}`, 'AlertingService');
        } else {
          this.logger.log(`[Alerting] Webhook enviado: ${payload.title}`, 'AlertingService');
        }
      } finally {
        clearTimeout(timeout);
      }
    } catch (e: any) {
      this.logger.warn(`[Alerting] Falha no webhook (non-blocking): ${e?.message ?? 'unknown'}`, 'AlertingService');
    }
  }
}
