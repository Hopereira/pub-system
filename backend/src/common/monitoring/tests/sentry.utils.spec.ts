import {
  sanitizeSentryData,
  maskEmail,
  sanitizeUrl,
  buildSentryRequestContext,
  buildJobContext,
  buildWebhookContext,
} from '../sentry.utils';

describe('sentry.utils', () => {
  describe('maskEmail', () => {
    it('mascara email com local > 1 char', () => {
      expect(maskEmail('user@example.com')).toBe('u***@example.com');
    });

    it('mascara email com local de 1 char', () => {
      expect(maskEmail('u@example.com')).toBe('***@example.com');
    });

    it('retorna [masked] para entrada inválida', () => {
      expect(maskEmail('')).toBe('[masked]');
      expect(maskEmail('invalidemail')).toBe('[masked]');
      expect(maskEmail(null as any)).toBe('[masked]');
    });
  });

  describe('sanitizeSentryData', () => {
    it('mascara campos sensíveis', () => {
      const result = sanitizeSentryData({
        password: 'secret123',
        senha: 'minha-senha',
        token: 'eyJhbGc...',
        authorization: 'Bearer xyz',
        cookie: 'session=abc',
        webhookSecret: 'whsec_xxx',
      });

      expect(result.password).toBe('[REDACTED]');
      expect(result.senha).toBe('[REDACTED]');
      expect(result.token).toBe('[REDACTED]');
      expect(result.authorization).toBe('[REDACTED]');
      expect(result.cookie).toBe('[REDACTED]');
      expect(result.webhookSecret).toBe('[REDACTED]');
    });

    it('não remove campos seguros', () => {
      const result = sanitizeSentryData({
        tenantId: 'tenant-123',
        method: 'POST',
        statusCode: 500,
        requestId: 'req-abc',
      });

      expect(result.tenantId).toBe('tenant-123');
      expect(result.method).toBe('POST');
      expect(result.statusCode).toBe(500);
      expect(result.requestId).toBe('req-abc');
    });

    it('trunca strings muito longas', () => {
      const longString = 'a'.repeat(600);
      const result = sanitizeSentryData({ description: longString });
      expect(result.description.length).toBeLessThan(600);
      expect(result.description).toContain('[truncated]');
    });

    it('mascara campos independente de casing e separadores', () => {
      const result = sanitizeSentryData({
        'access-token': 'abc',
        AccessToken: 'xyz',
        refresh_token: 'rt',
      });

      expect(result['access-token']).toBe('[REDACTED]');
      expect(result['AccessToken']).toBe('[REDACTED]');
      expect(result['refresh_token']).toBe('[REDACTED]');
    });

    it('retorna objeto vazio para entrada inválida', () => {
      expect(sanitizeSentryData(null as any)).toEqual({});
      expect(sanitizeSentryData(undefined as any)).toEqual({});
    });

    it('representa arrays como placeholder', () => {
      const result = sanitizeSentryData({ items: [1, 2, 3] });
      expect(result.items).toBe('[array]');
    });
  });

  describe('sanitizeUrl', () => {
    it('remove query string', () => {
      expect(sanitizeUrl('/api/users?token=abc&password=123')).toBe('/api/users');
    });

    it('trunca URLs longas', () => {
      const longUrl = '/api/' + 'a'.repeat(300);
      expect(sanitizeUrl(longUrl).length).toBeLessThanOrEqual(200);
    });

    it('retorna [unknown] para entrada inválida', () => {
      expect(sanitizeUrl('')).toBe('[unknown]');
      expect(sanitizeUrl(null as any)).toBe('[unknown]');
    });
  });

  describe('buildSentryRequestContext', () => {
    it('extrai tags do request com dados completos', () => {
      const req = {
        requestId: 'req-123',
        user: { sub: 'user-1', email: 'admin@test.com', cargo: 'SUPER_ADMIN', tenantId: 't1' },
        method: 'POST',
        url: '/super-admin/test',
      };

      const { tags, extras } = buildSentryRequestContext(req);

      expect(tags['request_id']).toBe('req-123');
      expect(tags['tenant_id']).toBe('t1');
      expect(tags['user_role']).toBe('SUPER_ADMIN');
      expect(tags['method']).toBe('POST');
      expect(tags['route']).toBe('/super-admin/test');
    });

    it('mascara email no extras', () => {
      const req = { user: { email: 'user@test.com', sub: '1' }, method: 'GET', url: '/' };
      const { extras } = buildSentryRequestContext(req);
      expect(extras['user_email_masked']).toMatch(/u\*\*\*@test\.com/);
    });

    it('nunca inclui Authorization, cookie ou body', () => {
      const req = {
        headers: { authorization: 'Bearer secret', cookie: 'session=abc' },
        body: { password: 'secret' },
        method: 'POST',
        url: '/api',
      };

      const { tags, extras } = buildSentryRequestContext(req);
      const all = { ...tags, ...extras };

      expect(JSON.stringify(all)).not.toContain('Bearer secret');
      expect(JSON.stringify(all)).not.toContain('session=abc');
      expect(JSON.stringify(all)).not.toContain('password');
    });

    it('funciona com request vazio', () => {
      const { tags, extras } = buildSentryRequestContext({});
      expect(tags).toBeDefined();
      expect(extras).toBeDefined();
    });
  });

  describe('buildJobContext', () => {
    it('cria tags do job com contexto completo', () => {
      const tags = buildJobContext('BackupCheckJob', {
        tenantId: 'tenant-x',
        attempt: 2,
        queueName: 'backup-queue',
        requestId: 'req-99',
      });

      expect(tags['job_name']).toBe('BackupCheckJob');
      expect(tags['tenant_id']).toBe('tenant-x');
      expect(tags['job_attempt']).toBe('2');
      expect(tags['queue_name']).toBe('backup-queue');
      expect(tags['request_id']).toBe('req-99');
    });

    it('funciona sem contexto opcional', () => {
      const tags = buildJobContext('SupportSlaCheckJob');
      expect(tags['job_name']).toBe('SupportSlaCheckJob');
    });
  });

  describe('buildWebhookContext', () => {
    it('cria tags do webhook com contexto seguro', () => {
      const tags = buildWebhookContext({
        gateway: 'mercado_pago',
        eventType: 'payment',
        tenantId: 'tenant-1',
        transactionId: 'tx-123',
        status: 'approved',
      });

      expect(tags['gateway']).toBe('mercado_pago');
      expect(tags['event_type']).toBe('payment');
      expect(tags['tenant_id']).toBe('tenant-1');
      expect(tags['transaction_id']).toBe('tx-123');
      expect(tags['payment_status']).toBe('approved');
    });

    it('não inclui campos sensíveis', () => {
      const tags = buildWebhookContext({ gateway: 'picpay', eventType: 'charge' });
      expect(JSON.stringify(tags)).not.toContain('secret');
      expect(JSON.stringify(tags)).not.toContain('token');
      expect(JSON.stringify(tags)).not.toContain('signature');
    });
  });
});
