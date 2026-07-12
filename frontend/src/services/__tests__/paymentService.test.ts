import paymentService, { PaymentGateway } from '../paymentService';
import api from '../api';

jest.mock('../api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
  },
}));

describe('paymentService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('envia Idempotency-Key ao criar checkout', async () => {
    (api.post as jest.Mock).mockResolvedValue({
      data: {
        success: true,
        transactionId: 'tx-1',
        status: 'pending',
        checkoutUrl: 'https://checkout.example',
      },
    });

    const result = await paymentService.createCheckout(
      {
        targetPlan: 'PRO',
        billingCycle: 'monthly',
        gateway: PaymentGateway.MERCADO_PAGO,
        customer: { email: 'a@b.com', name: 'Admin' },
      },
      'checkout-key-1',
    );

    expect(api.post).toHaveBeenCalledWith(
      '/payments/checkout',
      {
        targetPlan: 'PRO',
        billingCycle: 'monthly',
        gateway: PaymentGateway.MERCADO_PAGO,
        customer: { email: 'a@b.com', name: 'Admin' },
      },
      { headers: { 'Idempotency-Key': 'checkout-key-1' } },
    );
    expect(result.transactionId).toBe('tx-1');
  });

  it('mantém compatibilidade quando a chave não é enviada', async () => {
    (api.post as jest.Mock).mockResolvedValue({ data: { success: true, status: 'pending' } });

    await paymentService.createCheckout({
      targetPlan: 'PRO',
      billingCycle: 'monthly',
      gateway: PaymentGateway.MERCADO_PAGO,
      customer: { email: 'a@b.com', name: 'Admin' },
    });

    expect(api.post).toHaveBeenCalledWith(
      '/payments/checkout',
      expect.any(Object),
      { headers: undefined },
    );
  });
});
