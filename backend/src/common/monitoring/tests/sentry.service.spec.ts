import { SentryService } from '../sentry.service';

describe('SentryService', () => {
  const mockCaptureException = jest.fn();
  const mockCaptureMessage = jest.fn();
  const mockWithScope = jest.fn((cb) => cb({ setTag: jest.fn(), setLevel: jest.fn() }));

  const mockSentry = {
    captureException: mockCaptureException,
    captureMessage: mockCaptureMessage,
    withScope: mockWithScope,
  };

  let serviceEnabled: SentryService;
  let serviceDisabled: SentryService;

  beforeEach(() => {
    jest.clearAllMocks();
    serviceEnabled = new SentryService(mockSentry);
    serviceDisabled = new SentryService(undefined);
  });

  describe('isEnabled', () => {
    it('retorna true quando Sentry está injetado', () => {
      expect(serviceEnabled.isEnabled).toBe(true);
    });

    it('retorna false quando Sentry não está injetado', () => {
      expect(serviceDisabled.isEnabled).toBe(false);
    });
  });

  describe('captureJobException', () => {
    it('captura exceção com contexto de job quando habilitado', () => {
      const error = new Error('Backup falhou');
      serviceEnabled.captureJobException(error, 'BackupCheckJob', { tenantId: 't1', attempt: 1 });

      expect(mockWithScope).toHaveBeenCalledTimes(1);
      expect(mockCaptureException).toHaveBeenCalledWith(error);
    });

    it('não faz nada quando desabilitado', () => {
      const error = new Error('Backup falhou');
      serviceDisabled.captureJobException(error, 'BackupCheckJob');

      expect(mockCaptureException).not.toHaveBeenCalled();
    });

    it('não propaga erros internos do Sentry', () => {
      mockWithScope.mockImplementationOnce(() => { throw new Error('Sentry error'); });
      expect(() =>
        serviceEnabled.captureJobException(new Error('test'), 'Job'),
      ).not.toThrow();
    });
  });

  describe('captureWebhookException', () => {
    it('captura exceção de webhook quando habilitado', () => {
      const error = new Error('Webhook inválido');
      serviceEnabled.captureWebhookException(error, {
        gateway: 'mercado_pago',
        eventType: 'payment',
        tenantId: 't2',
      });

      expect(mockWithScope).toHaveBeenCalledTimes(1);
      expect(mockCaptureException).toHaveBeenCalledWith(error);
    });

    it('não faz nada quando desabilitado', () => {
      serviceDisabled.captureWebhookException(new Error('x'), { gateway: 'picpay' });
      expect(mockCaptureException).not.toHaveBeenCalled();
    });

    it('não propaga erros internos do Sentry', () => {
      mockWithScope.mockImplementationOnce(() => { throw new Error('Sentry error'); });
      expect(() =>
        serviceEnabled.captureWebhookException(new Error('test'), { gateway: 'test' }),
      ).not.toThrow();
    });
  });

  describe('captureMessage', () => {
    it('captura mensagem quando habilitado', () => {
      serviceEnabled.captureMessage('Mensagem de teste', 'warning');
      expect(mockCaptureMessage).toHaveBeenCalledWith('Mensagem de teste');
    });

    it('não faz nada quando desabilitado', () => {
      serviceDisabled.captureMessage('msg');
      expect(mockCaptureMessage).not.toHaveBeenCalled();
    });
  });
});
