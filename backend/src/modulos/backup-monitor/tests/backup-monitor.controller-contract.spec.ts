import * as fs from 'fs';
import * as path from 'path';

describe('BackupMonitorController validation HTTP contract', () => {
  it('keeps POST validate explicitly returning HTTP 201', () => {
    const source = fs.readFileSync(
      path.join(__dirname, '..', 'backup-monitor.controller.ts'),
      'utf8',
    );

    expect(source).toMatch(
      /@Post\('super-admin\/backups\/records\/:id\/validate'\)\s+@HttpCode\(HttpStatus\.CREATED\)/,
    );
  });
});
