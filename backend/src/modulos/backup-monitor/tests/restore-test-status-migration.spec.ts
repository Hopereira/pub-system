import { SetBackupRestoreTestDefaultNotTested1752600000000 } from '../../../database/migrations/1752600000000-SetBackupRestoreTestDefaultNotTested';

describe('SetBackupRestoreTestDefaultNotTested1752600000000 migration', () => {
  it('altera apenas o default e não atualiza registros históricos', async () => {
    const migration = new SetBackupRestoreTestDefaultNotTested1752600000000();
    const queries: string[] = [];
    const queryRunner = {
      query: jest.fn(async (sql: string) => {
        queries.push(sql);
      }),
    };

    await migration.up(queryRunner as any);

    expect(queries).toHaveLength(1);
    expect(queries[0]).toContain('ALTER COLUMN "restore_test_status" SET DEFAULT \'not_tested\'');
    expect(queries[0]).not.toContain('UPDATE "backup_records"');
  });
});
