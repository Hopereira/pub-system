import { AuditProcessor } from './audit.processor';

describe('AuditProcessor nullable global entityId contract', () => {
  it('persists a global audit payload with entityId omitted as NULL-compatible', async () => {
    const repository = {
      create: jest.fn((data) => data),
      save: jest.fn(async (data) => data),
    };
    const processor = new AuditProcessor(repository as any);

    const result = await processor.process({
      data: {
        action: 'BACKUP_RESTORE_TEST_PASSED',
        entityName: 'BackupRestoreTest',
      },
    } as any);

    expect(repository.create).toHaveBeenCalledWith(expect.objectContaining({
      action: 'BACKUP_RESTORE_TEST_PASSED',
      entityName: 'BackupRestoreTest',
      entityId: undefined,
    }));
    expect(repository.save).toHaveBeenCalledWith(repository.create.mock.results[0].value);
    expect(result).toEqual(repository.create.mock.results[0].value);
  });
});
