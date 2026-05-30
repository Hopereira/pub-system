import { Test, TestingModule } from '@nestjs/testing';
import { AlertingService } from '../alerting.service';
import { LoggerService } from '../../../common/logger/logger.service';
import { EmailService, EmailStatus } from '../../../common/email/email.service';
import { sanitize, formatExternalMessage } from '../alert-sanitizer';

const mockLogger = {
  log: jest.fn(),
  warn: jest.fn(),
  debug: jest.fn(),
  error: jest.fn(),
  critical: jest.fn(),
};

const mockEmailService = {
  send: jest.fn().mockResolvedValue({ status: EmailStatus.SENT }),
  isEnabled: jest.fn().mockReturnValue(true),
};

const baseAlert = {
  severity: 'critical' as const,
  title: 'API degradada',
  message: 'O endpoint de health retornou 500.',
  source: 'smoke_check',
  actionRoute: '/super-admin/incidentes',
};

function setupEnv(overrides: Record<string, string> = {}) {
  const defaults: Record<string, string> = {
    ALERTING_ENABLED: 'true',
    ALERTING_TELEGRAM_ENABLED: 'false',
    ALERTING_EMAIL_ENABLED: 'false',
    ALERTING_WEBHOOK_ENABLED: 'false',
    ALERTING_SEND_INFO: 'false',
  };
  const merged = { ...defaults, ...overrides };
  for (const [k, v] of Object.entries(merged)) {
    process.env[k] = v;
  }
}

function clearEnv() {
  const keys = [
    'ALERTING_ENABLED', 'ALERTING_TELEGRAM_ENABLED', 'ALERTING_TELEGRAM_BOT_TOKEN',
    'ALERTING_TELEGRAM_CHAT_ID', 'ALERTING_EMAIL_ENABLED', 'ALERTING_EMAIL_TO',
    'ALERTING_WEBHOOK_ENABLED', 'ALERTING_WEBHOOK_URL', 'ALERTING_WEBHOOK_SECRET',
    'ALERTING_SEND_INFO',
  ];
  for (const k of keys) delete process.env[k];
}

async function buildService(envOverrides: Record<string, string> = {}): Promise<AlertingService> {
  clearEnv();
  setupEnv(envOverrides);

  const module: TestingModule = await Test.createTestingModule({
    providers: [
      AlertingService,
      { provide: LoggerService, useValue: mockLogger },
      { provide: EmailService, useValue: mockEmailService },
    ],
  }).compile();

  return module.get<AlertingService>(AlertingService);
}

describe('AlertingService', () => {
  beforeEach(() => jest.clearAllMocks());
  afterAll(() => clearEnv());

  // ─── 1. ALERTING_ENABLED=false ─────────────────────────────────────────────

  describe('quando ALERTING_ENABLED=false', () => {
    it('não envia nada e retorna sem erro', async () => {
      const service = await buildService({ ALERTING_ENABLED: 'false' });
      await expect(service.send(baseAlert)).resolves.not.toThrow();
      expect(mockEmailService.send).not.toHaveBeenCalled();
    });
  });

  // ─── 2. severity info com ALERTING_SEND_INFO=false ────────────────────────

  describe('severity info', () => {
    it('não envia info quando ALERTING_SEND_INFO=false', async () => {
      const service = await buildService({
        ALERTING_ENABLED: 'true',
        ALERTING_EMAIL_ENABLED: 'true',
        ALERTING_EMAIL_TO: 'admin@test.com',
        ALERTING_SEND_INFO: 'false',
      });
      await service.send({ ...baseAlert, severity: 'info' });
      expect(mockEmailService.send).not.toHaveBeenCalled();
    });

    it('envia info quando ALERTING_SEND_INFO=true', async () => {
      const service = await buildService({
        ALERTING_ENABLED: 'true',
        ALERTING_EMAIL_ENABLED: 'true',
        ALERTING_EMAIL_TO: 'admin@test.com',
        ALERTING_SEND_INFO: 'true',
      });
      await service.send({ ...baseAlert, severity: 'info' });
      expect(mockEmailService.send).toHaveBeenCalledTimes(1);
    });
  });

  // ─── 3. Telegram ───────────────────────────────────────────────────────────

  describe('sendTelegram', () => {
    it('não envia se ALERTING_TELEGRAM_ENABLED=false', async () => {
      global.fetch = jest.fn();
      const service = await buildService({ ALERTING_TELEGRAM_ENABLED: 'false' });
      await service.sendTelegram(baseAlert);
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('não envia se TOKEN ou CHAT_ID ausentes', async () => {
      global.fetch = jest.fn();
      const service = await buildService({
        ALERTING_TELEGRAM_ENABLED: 'true',
      });
      await service.sendTelegram(baseAlert);
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('envia quando TOKEN e CHAT_ID configurados', async () => {
      global.fetch = jest.fn().mockResolvedValue({ ok: true });
      const service = await buildService({
        ALERTING_TELEGRAM_ENABLED: 'true',
        ALERTING_TELEGRAM_BOT_TOKEN: 'bot123:token',
        ALERTING_TELEGRAM_CHAT_ID: '-100123456',
      });
      await service.sendTelegram(baseAlert);
      expect(global.fetch).toHaveBeenCalledTimes(1);
      const [url] = (global.fetch as jest.Mock).mock.calls[0];
      expect(url).toContain('api.telegram.org');
    });

    it('não lança exceção quando Telegram falha', async () => {
      global.fetch = jest.fn().mockRejectedValue(new Error('network error'));
      const service = await buildService({
        ALERTING_TELEGRAM_ENABLED: 'true',
        ALERTING_TELEGRAM_BOT_TOKEN: 'bot123:token',
        ALERTING_TELEGRAM_CHAT_ID: '-100123456',
      });
      await expect(service.sendTelegram(baseAlert)).resolves.not.toThrow();
      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.stringContaining('non-blocking'),
        'AlertingService',
      );
    });

    it('não lança exceção quando Telegram retorna status não-ok', async () => {
      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 429 });
      const service = await buildService({
        ALERTING_TELEGRAM_ENABLED: 'true',
        ALERTING_TELEGRAM_BOT_TOKEN: 'bot123:token',
        ALERTING_TELEGRAM_CHAT_ID: '-100123456',
      });
      await expect(service.sendTelegram(baseAlert)).resolves.not.toThrow();
    });
  });

  // ─── 4. E-mail ─────────────────────────────────────────────────────────────

  describe('sendEmail', () => {
    it('não envia se ALERTING_EMAIL_ENABLED=false', async () => {
      const service = await buildService({ ALERTING_EMAIL_ENABLED: 'false' });
      await service.sendEmail(baseAlert);
      expect(mockEmailService.send).not.toHaveBeenCalled();
    });

    it('não envia se ALERTING_EMAIL_TO não configurado', async () => {
      const service = await buildService({ ALERTING_EMAIL_ENABLED: 'true' });
      await service.sendEmail(baseAlert);
      expect(mockEmailService.send).not.toHaveBeenCalled();
    });

    it('envia e-mail critical corretamente', async () => {
      const service = await buildService({
        ALERTING_EMAIL_ENABLED: 'true',
        ALERTING_EMAIL_TO: 'admin@pubsystem.com.br',
      });
      await service.sendEmail(baseAlert);
      expect(mockEmailService.send).toHaveBeenCalledTimes(1);
      const call = mockEmailService.send.mock.calls[0][0];
      expect(call.to).toBe('admin@pubsystem.com.br');
      expect(call.subject).toContain('CRITICAL');
    });

    it('não lança exceção se EmailService falhar', async () => {
      mockEmailService.send.mockRejectedValueOnce(new Error('SMTP down'));
      const service = await buildService({
        ALERTING_EMAIL_ENABLED: 'true',
        ALERTING_EMAIL_TO: 'admin@pubsystem.com.br',
      });
      await expect(service.sendEmail(baseAlert)).resolves.not.toThrow();
    });
  });

  // ─── 5. Webhook ────────────────────────────────────────────────────────────

  describe('sendWebhook', () => {
    it('não envia se ALERTING_WEBHOOK_ENABLED=false', async () => {
      global.fetch = jest.fn();
      const service = await buildService({ ALERTING_WEBHOOK_ENABLED: 'false' });
      await service.sendWebhook(baseAlert);
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('envia com X-Alerting-Secret quando configurado', async () => {
      global.fetch = jest.fn().mockResolvedValue({ ok: true });
      const service = await buildService({
        ALERTING_WEBHOOK_ENABLED: 'true',
        ALERTING_WEBHOOK_URL: 'https://hooks.example.com/alert',
        ALERTING_WEBHOOK_SECRET: 'my-secret-123',
      });
      await service.sendWebhook(baseAlert);
      const [, opts] = (global.fetch as jest.Mock).mock.calls[0];
      expect(opts.headers['X-Alerting-Secret']).toBe('my-secret-123');
    });

    it('não inclui tenantId ou metadata no payload do webhook', async () => {
      global.fetch = jest.fn().mockResolvedValue({ ok: true });
      const service = await buildService({
        ALERTING_WEBHOOK_ENABLED: 'true',
        ALERTING_WEBHOOK_URL: 'https://hooks.example.com/alert',
      });
      await service.sendWebhook({
        ...baseAlert,
        tenantId: 'secret-tenant-id',
        metadata: { senha: 'hunter2', token: 'abc' },
      });
      const [, opts] = (global.fetch as jest.Mock).mock.calls[0];
      const body = JSON.parse(opts.body);
      expect(body).not.toHaveProperty('tenantId');
      expect(body).not.toHaveProperty('metadata');
    });

    it('não lança exceção quando webhook falha', async () => {
      global.fetch = jest.fn().mockRejectedValue(new Error('timeout'));
      const service = await buildService({
        ALERTING_WEBHOOK_ENABLED: 'true',
        ALERTING_WEBHOOK_URL: 'https://hooks.example.com/alert',
      });
      await expect(service.sendWebhook(baseAlert)).resolves.not.toThrow();
    });
  });

  // ─── 6. Sanitizer ──────────────────────────────────────────────────────────

  describe('sanitize helper', () => {
    it('remove token da mensagem', () => {
      expect(sanitize('token=abc123xyz')).toBe('token=[REDACTED]');
    });

    it('remove senha da mensagem', () => {
      expect(sanitize('senha=minha_senha_secreta')).toBe('senha=[REDACTED]');
    });

    it('remove authorization header', () => {
      const result = sanitize('authorization=Bearer eyJ...');
      expect(result).not.toContain('Bearer eyJ');
    });

    it('remove CPF', () => {
      const result = sanitize('CPF do usuário: 123.456.789-00');
      expect(result).not.toContain('123.456.789-00');
      expect(result).toContain('[CPF REDACTED]');
    });

    it('remove stack trace', () => {
      const msg = 'Erro ocorreu\n    at Object.send (service.ts:42:10)';
      const result = sanitize(msg);
      expect(result).not.toContain('at Object');
    });

    it('limita tamanho a 400 chars', () => {
      const long = 'A'.repeat(500);
      expect(sanitize(long).length).toBeLessThanOrEqual(400);
    });

    it('formata mensagem externa corretamente', () => {
      const msg = formatExternalMessage({
        severity: 'critical',
        title: 'API fora',
        message: 'Health check falhou',
        source: 'smoke',
        actionRoute: '/super-admin/incidentes',
      });
      expect(msg).toContain('🚨');
      expect(msg).toContain('CRITICAL');
      expect(msg).toContain('/super-admin/incidentes');
    });
  });

  // ─── 7. send() agrega todos os canais ─────────────────────────────────────

  describe('send() — integração', () => {
    it('chama os 3 canais e não lança exceção mesmo que todos falhem', async () => {
      global.fetch = jest.fn().mockRejectedValue(new Error('network'));
      mockEmailService.send.mockRejectedValueOnce(new Error('smtp'));
      const service = await buildService({
        ALERTING_ENABLED: 'true',
        ALERTING_TELEGRAM_ENABLED: 'true',
        ALERTING_TELEGRAM_BOT_TOKEN: 'bot:token',
        ALERTING_TELEGRAM_CHAT_ID: '-999',
        ALERTING_EMAIL_ENABLED: 'true',
        ALERTING_EMAIL_TO: 'admin@test.com',
        ALERTING_WEBHOOK_ENABLED: 'true',
        ALERTING_WEBHOOK_URL: 'https://hooks.test.com',
      });
      await expect(service.send(baseAlert)).resolves.not.toThrow();
    });
  });
});
