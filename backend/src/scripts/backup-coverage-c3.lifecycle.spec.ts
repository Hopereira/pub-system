import { spawn } from 'node:child_process';
import * as path from 'node:path';

type ChildResult = {
  code: number | null;
  stderr: string;
  stdout: string;
};

function runIsolatedCli(shouldFail = false): Promise<ChildResult> {
  const scriptPath = path.resolve(__dirname, 'backup-coverage-c3.ts');
  const childScript = `
    const { runCli } = require(${JSON.stringify(scriptPath)});
    const app = {
      get() {
        return {
          createBackup: async () => {
            ${shouldFail ? "throw new Error('isolated backup failure');" : "return { fileName: 'isolated.sql.gz', fileSizeBytes: 1, durationMs: 1, checksumSha256: 'a'.repeat(64), backupRunId: 'run', coverageBatchId: 'batch' };"}
          },
        };
      },
      close: async () => {},
    };
    runCli(async () => app).catch((error) => {
      process.stderr.write('harness: ' + error.message + '\\n');
      process.exitCode = 1;
    });
  `;

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['-r', 'ts-node/register/transpile-only', '-r', 'tsconfig-paths/register', '-e', childScript], {
      cwd: path.resolve(__dirname, '../..'),
      env: { ...process.env, BACKUP_CLI_DIAGNOSTICS: 'true' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.once('error', reject);
    child.once('exit', (code) => resolve({ code, stderr, stdout }));
  });
}

describe('backup C3 CLI lifecycle', () => {
  jest.setTimeout(15_000);

  it('exits naturally after app.close on success', async () => {
    const result = await runIsolatedCli();

    expect(result.code).toBe(0);
    expect(result.stdout.trimStart()).toMatch(/^\{/);
    expect(JSON.parse(result.stdout.trim()).c3Verified).toBe(true);
    expect(result.stdout).not.toContain('C3_BACKUP_RESULT=');
    expect(result.stderr).toContain('C3_DIAG CLI_START');
    expect(result.stderr).toContain('C3_DIAG APP_CREATED');
    expect(result.stderr).toContain('C3_DIAG BACKUP_START');
    expect(result.stderr).toContain('C3_DIAG BACKUP_DONE');
    expect(result.stderr).toContain('C3_DIAG APP_CLOSE_START');
    expect(result.stderr).toContain('C3_DIAG APP_CLOSE_DONE');
    expect(result.stderr).toContain('C3_DIAG POST_CLOSE_T250');
    expect(result.stderr).toContain('C3_DIAG BEFORE_EXIT');
    expect(result.stderr).toContain('C3_DIAG EXIT');
    expect(result.stderr).toContain('code=0');
  });

  it('closes the app and exits naturally on backup failure', async () => {
    const result = await runIsolatedCli(true);

    expect(result.code).toBe(1);
    expect(result.stderr).toContain('C3_DIAG BACKUP_START');
    expect(result.stderr).toContain('C3_DIAG APP_CLOSE_START');
    expect(result.stderr).toContain('C3_DIAG APP_CLOSE_DONE');
    expect(result.stderr).toContain('C3_DIAG POST_CLOSE_T250');
    expect(result.stderr).toContain('C3_DIAG BEFORE_EXIT');
    expect(result.stderr).toContain('C3_DIAG EXIT');
    expect(result.stderr).toContain('code=1');
  });
});
