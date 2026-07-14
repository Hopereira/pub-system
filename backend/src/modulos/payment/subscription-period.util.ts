import { BadRequestException } from '@nestjs/common';
import { BillingCycle } from './entities/subscription.entity';

export interface SubscriptionPeriod {
  currentPeriodStart: Date;
  currentPeriodEnd: Date;
  nextBillingDate: Date;
}

function assertValidDate(value: Date, fieldName: string): void {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
    throw new BadRequestException(`${fieldName} inválida`);
  }
}

function cloneDate(value: Date): Date {
  return new Date(value.getTime());
}

function addCalendarMonthsUtc(value: Date, months: number): Date {
  const year = value.getUTCFullYear();
  const month = value.getUTCMonth() + months;
  const day = value.getUTCDate();
  const hours = value.getUTCHours();
  const minutes = value.getUTCMinutes();
  const seconds = value.getUTCSeconds();
  const milliseconds = value.getUTCMilliseconds();

  const targetMonthStart = new Date(Date.UTC(year, month, 1, hours, minutes, seconds, milliseconds));
  const lastDayOfTargetMonth = new Date(Date.UTC(
    targetMonthStart.getUTCFullYear(),
    targetMonthStart.getUTCMonth() + 1,
    0,
  )).getUTCDate();

  return new Date(Date.UTC(
    targetMonthStart.getUTCFullYear(),
    targetMonthStart.getUTCMonth(),
    Math.min(day, lastDayOfTargetMonth),
    hours,
    minutes,
    seconds,
    milliseconds,
  ));
}

export function calculateSubscriptionPeriod(start: Date, billingCycle: BillingCycle): SubscriptionPeriod {
  assertValidDate(start, 'Data inicial do período');

  const currentPeriodStart = cloneDate(start);
  const monthsToAdd = billingCycle === BillingCycle.YEARLY ? 12 : 1;
  const currentPeriodEnd = addCalendarMonthsUtc(currentPeriodStart, monthsToAdd);

  if (currentPeriodEnd <= currentPeriodStart) {
    throw new BadRequestException('Período de assinatura inválido');
  }

  return {
    currentPeriodStart,
    currentPeriodEnd,
    nextBillingDate: cloneDate(currentPeriodEnd),
  };
}

export function parseProviderDate(value: unknown): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : cloneDate(value);
  }

  if (typeof value !== 'string' || value.trim() === '') {
    return null;
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
