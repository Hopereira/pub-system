import 'reflect-metadata';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import type { Type } from '@nestjs/common';
import { PaymentGateway } from '../entities/payment-config.entity';
import { BillingCycle } from '../entities/subscription.entity';
import { TenantPlano } from '../../../common/tenant/entities/tenant.entity';
import { PaymentController } from '../payment.controller';

const validCheckout = {
  targetPlan: TenantPlano.BASIC,
  billingCycle: BillingCycle.MONTHLY,
  gateway: PaymentGateway.MERCADO_PAGO,
  customer: {
    email: 'synthetic@example.test',
    name: 'Synthetic Customer',
    document: 'synthetic-document',
  },
};

function bodyMetatype(methodName: 'createCheckout' | 'createSubscription'): Type<any> {
  const parameterTypes = Reflect.getMetadata(
    'design:paramtypes',
    PaymentController.prototype,
    methodName,
  ) as Type<any>[] | undefined;

  if (!parameterTypes?.[0]) {
    throw new Error(`Body metatype ausente para ${methodName}`);
  }

  return parameterTypes[0];
}

async function validateBody(
  methodName: 'createCheckout' | 'createSubscription',
  value: unknown,
) {
  const pipe = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    forbidUnknownValues: true,
  });

  return pipe.transform(value, {
    type: 'body',
    metatype: bodyMetatype(methodName),
  });
}

describe('PaymentController checkout DTO validation', () => {
  it('accepts the documented checkout fields under the runtime whitelist pipe', async () => {
    const transformed = await validateBody('createCheckout', validCheckout);

    expect(transformed).toEqual(validCheckout);
  });

  it('shares the validated DTO with subscription creation', async () => {
    expect(bodyMetatype('createSubscription')).toBe(bodyMetatype('createCheckout'));
    await expect(validateBody('createSubscription', validCheckout)).resolves.toEqual(validCheckout);
  });

  it('rejects tenant ownership fields at the top level and inside customer', async () => {
    await expect(validateBody('createCheckout', {
      ...validCheckout,
      tenantId: 'synthetic-tenant',
    })).rejects.toBeInstanceOf(BadRequestException);

    await expect(validateBody('createCheckout', {
      ...validCheckout,
      customer: { ...validCheckout.customer, tenantId: 'synthetic-tenant' },
    })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects invalid enums, malformed customer fields, and missing required values', async () => {
    await expect(validateBody('createCheckout', {
      ...validCheckout,
      targetPlan: 'NOT_A_PLAN',
    })).rejects.toBeInstanceOf(BadRequestException);

    await expect(validateBody('createCheckout', {
      ...validCheckout,
      billingCycle: 'weekly',
    })).rejects.toBeInstanceOf(BadRequestException);

    await expect(validateBody('createCheckout', {
      ...validCheckout,
      gateway: 'unknown_gateway',
    })).rejects.toBeInstanceOf(BadRequestException);

    await expect(validateBody('createCheckout', {
      ...validCheckout,
      customer: { ...validCheckout.customer, email: 'not-an-email' },
    })).rejects.toBeInstanceOf(BadRequestException);

    await expect(validateBody('createCheckout', {
      ...validCheckout,
      customer: { email: validCheckout.customer.email },
    })).rejects.toBeInstanceOf(BadRequestException);
  });
});
