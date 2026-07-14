import { BadRequestException } from '@nestjs/common';
import { BillingCycle } from '../entities/subscription.entity';
import { calculateSubscriptionPeriod } from '../subscription-period.util';

describe('calculateSubscriptionPeriod', () => {
  it('calcula período mensal com mês calendário em UTC', () => {
    const start = new Date('2026-05-10T12:30:15.250Z');
    const period = calculateSubscriptionPeriod(start, BillingCycle.MONTHLY);

    expect(period.currentPeriodStart.toISOString()).toBe('2026-05-10T12:30:15.250Z');
    expect(period.currentPeriodEnd.toISOString()).toBe('2026-06-10T12:30:15.250Z');
    expect(period.nextBillingDate.toISOString()).toBe('2026-06-10T12:30:15.250Z');
  });

  it('calcula período anual com ano calendário em UTC', () => {
    const start = new Date('2026-05-10T12:30:15.250Z');
    const period = calculateSubscriptionPeriod(start, BillingCycle.YEARLY);

    expect(period.currentPeriodStart.toISOString()).toBe('2026-05-10T12:30:15.250Z');
    expect(period.currentPeriodEnd.toISOString()).toBe('2027-05-10T12:30:15.250Z');
  });

  it('trata 31 de janeiro como último dia de fevereiro no ciclo mensal', () => {
    const period = calculateSubscriptionPeriod(
      new Date('2026-01-31T10:00:00.000Z'),
      BillingCycle.MONTHLY,
    );

    expect(period.currentPeriodEnd.toISOString()).toBe('2026-02-28T10:00:00.000Z');
  });

  it('preserva 31 de janeiro para fevereiro em ano bissexto no ciclo mensal', () => {
    const period = calculateSubscriptionPeriod(
      new Date('2028-01-31T10:00:00.000Z'),
      BillingCycle.MONTHLY,
    );

    expect(period.currentPeriodEnd.toISOString()).toBe('2028-02-29T10:00:00.000Z');
  });

  it('trata 29 de fevereiro + um ano como 28 de fevereiro', () => {
    const period = calculateSubscriptionPeriod(
      new Date('2028-02-29T10:00:00.000Z'),
      BillingCycle.YEARLY,
    );

    expect(period.currentPeriodEnd.toISOString()).toBe('2029-02-28T10:00:00.000Z');
  });

  it('preserva horário UTC ao atravessar fim de ano', () => {
    const period = calculateSubscriptionPeriod(
      new Date('2026-12-31T23:59:59.999Z'),
      BillingCycle.MONTHLY,
    );

    expect(period.currentPeriodEnd.toISOString()).toBe('2027-01-31T23:59:59.999Z');
  });

  it('não muta a data de entrada', () => {
    const start = new Date('2026-01-31T10:00:00.000Z');
    calculateSubscriptionPeriod(start, BillingCycle.MONTHLY);

    expect(start.toISOString()).toBe('2026-01-31T10:00:00.000Z');
  });

  it('rejeita data inválida', () => {
    expect(() => calculateSubscriptionPeriod(new Date('invalid'), BillingCycle.MONTHLY))
      .toThrow(BadRequestException);
  });
});
