import {
  assertConfiguredMigrationHistory,
  assertSafeRecoveryDatabaseEnvironment,
  makeRecoveryTestApplicationRole,
  makeRecoveryTestDatabaseName,
} from '../../../../test/helpers/isolated-recovery-postgres-context';

describe('isolated recovery PostgreSQL proof guards', () => {
  const safeEnvironment = {
    NODE_ENV: 'test',
    DB_HOST: '127.0.0.1',
    DB_PORT: '55432',
    DB_USER: 'synthetic_test_owner',
    DB_PASSWORD: 'synthetic-only',
    DB_DATABASE: 'pub_system_test',
  };

  it('accepts only explicit loopback *_test settings without DATABASE_URL', () => {
    expect(() => assertSafeRecoveryDatabaseEnvironment(safeEnvironment)).not.toThrow();
    for (const override of [
      { NODE_ENV: 'production' },
      { DB_HOST: 'database.internal' },
      { DB_HOST: 'postgres' },
      { DB_DATABASE: 'pub_system' },
      { DATABASE_URL: 'postgres://must-not-be-used' },
      { DB_USER: '' },
      { DB_PASSWORD: undefined },
      { DB_PORT: '70000' },
    ]) {
      expect(() => assertSafeRecoveryDatabaseEnvironment({ ...safeEnvironment, ...override }))
        .toThrow('Refusing recovery PostgreSQL proof');
    }
  });

  it('generates database and role names from only a validated random token', () => {
    const token = '11111111-2222-4333-8444-555555555555';
    expect(makeRecoveryTestDatabaseName(token)).toBe('pubsystem_restore_11111111222243338444555555555555_test');
    expect(makeRecoveryTestApplicationRole(token)).toBe('op44_restore_app_11111111222243338444555555555555');
    expect(() => makeRecoveryTestDatabaseName('unsafe-token')).toThrow('Invalid synthetic recovery database token.');
  });

  it('rejects incomplete, unknown, duplicate, and out-of-order configured recovery migration history', () => {
    const configured = [
      { name: 'FirstSyntheticMigration1795130000000' },
      { name: 'SecondSyntheticMigration1795140000000' },
    ];
    expect(() => assertConfiguredMigrationHistory(configured, [
      { id: 1, timestamp: 1795130000000, name: 'FirstSyntheticMigration1795130000000' },
      { id: 2, timestamp: 1795140000000, name: 'SecondSyntheticMigration1795140000000' },
    ])).not.toThrow();
    expect(() => assertConfiguredMigrationHistory(configured, [
      { id: 1, timestamp: 1795130000000, name: 'FirstSyntheticMigration1795130000000' },
    ])).toThrow('migration history is incomplete');
    expect(() => assertConfiguredMigrationHistory(configured, [
      { id: 1, timestamp: 1795130000000, name: 'UnknownMigration1795130000000' },
      { id: 2, timestamp: 1795140000000, name: 'SecondSyntheticMigration1795140000000' },
    ])).toThrow('migration history is not canonical');
    expect(() => assertConfiguredMigrationHistory(configured, [
      { id: 1, timestamp: 1795140000000, name: 'SecondSyntheticMigration1795140000000' },
      { id: 1, timestamp: 1795130000000, name: 'FirstSyntheticMigration1795130000000' },
    ])).toThrow('migration history is not canonical');
  });
});
