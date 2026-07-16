import { createPostgresIntegrationDataSourceOptions } from './postgres-integration-context';

describe('createPostgresIntegrationDataSourceOptions', () => {
  it('respeita DB_PORT explicitamente sem usar DATABASE_URL', () => {
    const options = createPostgresIntegrationDataSourceOptions({
      DB_HOST: '127.0.0.1',
      DB_PORT: '54329',
      DB_DATABASE: 'pub_system_test',
      DB_USER: 'postgres',
      DB_PASSWORD: 'testpass',
      DATABASE_URL: 'postgresql://must-not-be-used',
    });

    expect(options.host).toBe('127.0.0.1');
    expect(options.port).toBe(54329);
    expect(options.database).toBe('pub_system_test');
    expect(options.synchronize).toBe(false);
    expect(options.url).toBeUndefined();
  });
});
