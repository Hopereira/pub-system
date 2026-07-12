import { PaymentGateway } from './paymentService';

export interface CheckoutIntentKey {
  plan: string;
  billingCycle: 'monthly' | 'yearly';
  gateway: PaymentGateway;
  key: string;
}

export const createCheckoutIdempotencyKey = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `checkout-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
};

export const getCheckoutIdempotencyKey = (
  currentIntent: CheckoutIntentKey | null,
  nextIntent: Omit<CheckoutIntentKey, 'key'>,
  keyFactory = createCheckoutIdempotencyKey,
): CheckoutIntentKey => {
  if (
    currentIntent &&
    currentIntent.plan === nextIntent.plan &&
    currentIntent.billingCycle === nextIntent.billingCycle &&
    currentIntent.gateway === nextIntent.gateway
  ) {
    return currentIntent;
  }

  return {
    ...nextIntent,
    key: keyFactory(),
  };
};
