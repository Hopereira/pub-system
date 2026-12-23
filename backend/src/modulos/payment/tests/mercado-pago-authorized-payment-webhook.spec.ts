import { BadRequestException } from '@nestjs/common';
import { MercadoPagoGateway } from '../gateways/mercado-pago.gateway';

describe('MercadoPagoGateway — subscription_authorized_payment webhook', () => {
  it('rejects a non-numeric charge ID without contacting the provider', async () => {
    const gateway = new MercadoPagoGateway();
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: jest.fn().mockResolvedValue({}),
    } as unknown as Response);

    try {
      await expect(gateway.processWebhook({
        type: 'subscription_authorized_payment',
        action: 'created',
        data: { id: 'synthetic-authorized-payment-01' },
      })).rejects.toBeInstanceOf(BadRequestException);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
