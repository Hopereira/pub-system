import { assertSafeTestDatabase } from './assert-safe-test-database';

describe('assertSafeTestDatabase', () => {
  const valid = { nodeEnv: 'test', host: 'localhost', database: 'pub_system_test' };
  it('permite configuração local e CI explicitamente de teste', () => {
    expect(() => assertSafeTestDatabase(valid)).not.toThrow();
    expect(() => assertSafeTestDatabase({ ...valid, host: 'postgres' })).not.toThrow();
  });

  it.each([
    { ...valid, nodeEnv: undefined },
    { ...valid, nodeEnv: 'development' },
    { ...valid, nodeEnv: 'production' },
    { ...valid, database: 'pub_system' },
    { ...valid, database: undefined },
    { ...valid, host: 'db.example.com' },
    { ...valid, host: undefined },
    { ...valid, databaseUrl: 'postgresql://user:secret@localhost/pub_system_test' },
  ])('bloqueia configuração insegura', (input) => {
    expect(() => assertSafeTestDatabase(input)).toThrow('Refusing to run PostgreSQL integration tests against a non-test database.');
  });

  it('suporta allowlist explícita', () => {
    expect(() => assertSafeTestDatabase({ ...valid, host: 'ci-postgres', allowedHosts: ['ci-postgres'] })).not.toThrow();
  });

  it('não expõe credenciais na mensagem de erro', () => {
    expect(() => assertSafeTestDatabase({
      ...valid,
      databaseUrl: 'postgresql://user:secret@localhost/pub_system_test',
    })).toThrowError(new Error('Refusing to run PostgreSQL integration tests against a non-test database.'));
  });
});
