import { MercadoPagoGateway } from '../gateways/mercado-pago.gateway';

describe('MercadoPagoGateway subscriptions', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('creates a pending preapproval and returns the documented init_point in test mode', async () => {
    const gateway = new MercadoPagoGateway();
    gateway.initialize({ accessToken: 'synthetic-test-credential', sandbox: true });
    const providerResponse = {
      id: 'synthetic-subscription-id',
      status: 'pending',
      init_point: 'https://www.mercadopago.com.br/subscriptions/checkout?synthetic=1',
    };
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => providerResponse,
    } as Response);

    const result = await gateway.createSubscription({
      customer: { email: 'buyer@example.test', name: 'Synthetic Buyer' },
      planId: 'BASIC',
      planName: 'Synthetic Basic',
      price: 49,
      billingCycle: 'monthly',
      metadata: {
        externalReference: 'synthetic-local-subscription',
        backUrl: 'https://pubsystem.example.test/return',
      },
    });

    const [, request] = fetchMock.mock.calls[0];
    const body = JSON.parse(String(request?.body));
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.mercadopago.com/preapproval',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(body).toEqual(expect.objectContaining({
      status: 'pending',
      payer_email: 'buyer@example.test',
      external_reference: 'synthetic-local-subscription',
    }));
    expect(body).not.toHaveProperty('card_token_id');
    expect(result).toEqual(expect.objectContaining({
      success: true,
      subscriptionId: 'synthetic-subscription-id',
      checkoutUrl: providerResponse.init_point,
    }));
  });
});
