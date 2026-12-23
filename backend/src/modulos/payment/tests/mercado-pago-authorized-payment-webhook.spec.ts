import { MercadoPagoGateway } from '../gateways/mercado-pago.gateway';
import { PaymentGateway } from '../entities/payment-config.entity';

describe('MercadoPagoGateway — subscription_authorized_payment webhook', () => {
  it('records the event as unsupported without contacting the provider', async () => {
    const gateway = new MercadoPagoGateway();
    const fetchSpy = jest.spyOn(global, 'fetch');

    try {
      const result = await gateway.processWebhook({
        type: 'subscription_authorized_payment',
        action: 'created',
        data: { id: 'synthetic-authorized-payment-01' },
      });

      expect(result).toEqual({
        gateway: PaymentGateway.MERCADO_PAGO,
        event: 'created',
        status: 'unknown',
        statusResolution: {
          kind: 'unknown',
          rawStatus: 'unknown',
        },
      });
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
