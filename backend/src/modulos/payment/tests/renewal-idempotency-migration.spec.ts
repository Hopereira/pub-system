import { AddAuthorizedPaymentRenewalIdempotency1797984000000 } from '../../../database/migrations/1797984000000-AddAuthorizedPaymentRenewalIdempotency';

describe('AddAuthorizedPaymentRenewalIdempotency1797984000000', () => {
  it('creates a partial unique index for renewal charge IDs per gateway', async () => {
    const queryRunner = { query: jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce(undefined) };

    await new AddAuthorizedPaymentRenewalIdempotency1797984000000().up(queryRunner as any);

    expect(queryRunner.query).toHaveBeenCalledWith(expect.stringContaining(
      'CREATE UNIQUE INDEX IF NOT EXISTS "ux_payment_transactions_gateway_renewal_charge"',
    ));
    expect(queryRunner.query).toHaveBeenCalledWith(expect.stringContaining(
      'ON "payment_transactions" ("gateway", "externalTransactionId")',
    ));
    expect(queryRunner.query).toHaveBeenCalledWith(expect.stringContaining(
      'WHERE "type" = \'renewal\' AND "externalTransactionId" IS NOT NULL',
    ));
    expect(queryRunner.query).toHaveBeenCalledWith(expect.stringContaining(
      'HAVING COUNT(*) > 1',
    ));
  });

  it('aborts before index creation when existing renewal keys are duplicated', async () => {
    const queryRunner = {
      query: jest.fn().mockResolvedValueOnce([
        { gateway: 'mercado_pago', externalTransactionId: 'duplicate-charge-id' },
      ]),
    };

    await expect(
      new AddAuthorizedPaymentRenewalIdempotency1797984000000().up(queryRunner as any),
    ).rejects.toThrow('Duplicate renewal charge keys must be reconciled');

    expect(queryRunner.query).toHaveBeenCalledTimes(1);
  });

  it('drops the renewal charge index on rollback', async () => {
    const queryRunner = { query: jest.fn().mockResolvedValue(undefined) };

    await new AddAuthorizedPaymentRenewalIdempotency1797984000000().down(queryRunner as any);

    expect(queryRunner.query).toHaveBeenCalledWith(
      'DROP INDEX IF EXISTS "ux_payment_transactions_gateway_renewal_charge"',
    );
  });
});
