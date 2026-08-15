export interface SafeTestDatabaseInput {
  nodeEnv?: string;
  host?: string;
  database?: string;
  databaseUrl?: string;
  allowedHosts?: string[];
}

const MESSAGE = 'Refusing to run PostgreSQL integration tests against a non-test database.';

export function assertSafeTestDatabase(input: SafeTestDatabaseInput): void {
  const allowedHosts = input.allowedHosts ?? ['localhost', '127.0.0.1', 'postgres'];
  const host = input.host?.trim().toLowerCase();
  const database = input.database?.trim();
  const isAllowedDatabase = Boolean(database && (/_test/i.test(database) || /^pub_system_c3_diag_\d{8}_\d{6}$/.test(database)));

  // This suite performs transactional writes and may install temporary database
  // objects. DATABASE_URL is intentionally never accepted as an implicit source.
  if (
    input.nodeEnv !== 'test'
    || !database
    || !isAllowedDatabase
    || !host
    || !allowedHosts.map((allowedHost) => allowedHost.toLowerCase()).includes(host)
    || input.databaseUrl
  ) {
    throw new Error(MESSAGE);
  }
}
