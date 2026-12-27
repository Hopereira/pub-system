import { MercadoPagoGateway } from '../gateways/mercado-pago.gateway';
import { PagSeguroGateway } from '../gateways/pagseguro.gateway';
import { PicPayGateway } from '../gateways/picpay.gateway';
import type { CreatePaymentData, IPaymentGateway } from '../interfaces/payment-gateway.interface';

const paymentData: CreatePaymentData = {
  customer: { email: 'synthetic@example.test', name: 'Synthetic Customer' },
  amount: 1,
  description: 'Synthetic response classification',
  metadata: { externalReference: 'synthetic-transaction-1' },
};

const gatewayCases: Array<{ name: string; create: () => IPaymentGateway }> = [
  {
    name: 'Mercado Pago Preferences',
    create: () => {
      const gateway = new MercadoPagoGateway();
      gateway.initialize({ accessToken: 'synthetic-only', sandbox: true });
      return gateway;
    },
  },
  {
    name: 'PagBank Orders',
    create: () => {
      const gateway = new PagSeguroGateway();
      gateway.initialize({ accessToken: 'synthetic-only', sandbox: true });
      return gateway;
    },
  },
  {
    name: 'PicPay public payments',
    create: () => {
      const gateway = new PicPayGateway();
      gateway.initialize({ accessToken: 'synthetic-only', sandbox: true });
      return gateway;
    },
  },
];

describe.each(gatewayCases)('$name HTTP response classification', ({ create }) => {
  afterEach(() => jest.restoreAllMocks());

  it.each([429, 500, 599])(
    'treats HTTP %i as indeterminate without parsing provider details',
    async (status) => {
      const json = jest.fn();
      jest.spyOn(global, 'fetch').mockResolvedValue({
        ok: false,
        status,
        json,
      } as unknown as Response);

      await expect(create().createPayment(paymentData)).rejects.toThrow(
        'Resultado da criação do pagamento indeterminado.',
      );
      expect(json).not.toHaveBeenCalled();
    },
  );

  it.each([400, 409])(
    'preserves the existing failed result for HTTP %i',
    async (status) => {
      const body = {
        message: 'Synthetic client error',
        error_messages: [{ description: 'Synthetic client error' }],
      };
      jest.spyOn(global, 'fetch').mockResolvedValue({
        ok: false,
        status,
        json: jest.fn().mockResolvedValue(body),
      } as unknown as Response);

      await expect(create().createPayment(paymentData)).resolves.toMatchObject({
        success: false,
        status: 'error',
        error: 'Synthetic client error',
        rawResponse: body,
      });
    },
  );

  it('preserves a failed result for HTTP 400 with a malformed body', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status: 400,
      json: jest.fn().mockRejectedValue(new SyntaxError('Synthetic invalid JSON')),
    } as unknown as Response);

    await expect(create().createPayment(paymentData)).resolves.toMatchObject({
      success: false,
      status: 'error',
      error: 'Erro ao criar pagamento',
      rawResponse: {},
    });
  });

  it('preserves explicit HTTP 400 as failed when the valid JSON body is null', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: false,
      status: 400,
      json: jest.fn().mockResolvedValue(null),
    } as unknown as Response);

    await expect(create().createPayment(paymentData)).resolves.toMatchObject({
      success: false,
      status: 'error',
      error: 'Erro ao criar pagamento',
      rawResponse: null,
    });
  });

  it('keeps a malformed successful response indeterminate', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: jest.fn().mockRejectedValue(new SyntaxError('Synthetic invalid JSON')),
    } as unknown as Response);

    await expect(create().createPayment(paymentData)).rejects.toThrow(
      'Resultado da criação do pagamento indeterminado.',
    );
  });

  it('keeps a successful HTTP response without expected checkout fields indeterminate', async () => {
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: jest.fn().mockResolvedValue({}),
    } as unknown as Response);

    await expect(create().createPayment(paymentData)).rejects.toThrow(
      'Resultado da criação do pagamento indeterminado.',
    );
  });
});
