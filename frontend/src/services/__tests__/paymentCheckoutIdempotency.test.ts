import { getCheckoutIdempotencyKey } from '../paymentCheckoutIdempotency';
import { PaymentGateway } from '../paymentService';

describe('paymentCheckoutIdempotency', () => {
  it('preserva a mesma chave em retry da mesma intenção', () => {
    const factory = jest.fn(() => 'key-1');
    const first = getCheckoutIdempotencyKey(null, {
      plan: 'PRO',
      billingCycle: 'monthly',
      gateway: PaymentGateway.MERCADO_PAGO,
    }, factory);
    const retry = getCheckoutIdempotencyKey(first, {
      plan: 'PRO',
      billingCycle: 'monthly',
      gateway: PaymentGateway.MERCADO_PAGO,
    }, factory);

    expect(retry.key).toBe('key-1');
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('gera nova chave quando plano, ciclo ou gateway mudam', () => {
    const factory = jest.fn()
      .mockReturnValueOnce('key-1')
      .mockReturnValueOnce('key-2')
      .mockReturnValueOnce('key-3')
      .mockReturnValueOnce('key-4');

    const first = getCheckoutIdempotencyKey(null, {
      plan: 'PRO',
      billingCycle: 'monthly',
      gateway: PaymentGateway.MERCADO_PAGO,
    }, factory);
    const planChanged = getCheckoutIdempotencyKey(first, {
      plan: 'ENTERPRISE',
      billingCycle: 'monthly',
      gateway: PaymentGateway.MERCADO_PAGO,
    }, factory);
    const cycleChanged = getCheckoutIdempotencyKey(planChanged, {
      plan: 'ENTERPRISE',
      billingCycle: 'yearly',
      gateway: PaymentGateway.MERCADO_PAGO,
    }, factory);
    const gatewayChanged = getCheckoutIdempotencyKey(cycleChanged, {
      plan: 'ENTERPRISE',
      billingCycle: 'yearly',
      gateway: PaymentGateway.PICPAY,
    }, factory);

    expect([first.key, planChanged.key, cycleChanged.key, gatewayChanged.key]).toEqual([
      'key-1',
      'key-2',
      'key-3',
      'key-4',
    ]);
  });
});
