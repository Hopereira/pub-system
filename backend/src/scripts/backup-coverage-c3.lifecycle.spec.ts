import { spawn } from 'node:child_process';
import * as path from 'node:path';

type ChildResult = {
  code: number | null;
  stderr: string;
  stdout: string;
};

function runIsolatedCli(shouldFail = false, failBootstrap = false, failClose = false, throwUncaught = false, failNestProvider = false): Promise<ChildResult> {
  const scriptPath = path.resolve(__dirname, 'backup-coverage-c3.ts');
  const childScript = `
    const { runCli } = require(${JSON.stringify(scriptPath)});
    const app = {
      get() {
        return {
          createBackup: async () => {
            ${shouldFail ? "const error = new Error('isolated backup failure'); error.code = '42P01'; throw error;" : "return { fileName: 'isolated.sql.gz', fileSizeBytes: 1, durationMs: 1, checksumSha256: 'a'.repeat(64), backupRunId: 'run', coverageBatchId: 'batch' };"}
          },
        };
      },
      close: async () => {
        ${failClose ? "const error = new Error('isolated close failure'); error.code = 'ECONNRESET'; throw error;" : ''}
      },
    };
    runCli(async () => {
      ${failNestProvider ? "const { Module } = require('@nestjs/common'); const { NestFactory } = require('@nestjs/core'); class FailingProvider { constructor() { const error = new Error('isolated Nest provider failure'); error.code = '42P01'; throw error; } } class FailingModule {} Module({ providers: [FailingProvider] })(FailingModule); return NestFactory.createApplicationContext(FailingModule, { abortOnError: false, logger: ['error', 'warn', 'log', 'debug'] });" : throwUncaught ? "await new Promise(() => {});" : failBootstrap ? "throw new Error('isolated bootstrap failure');" : "return app;"}
    }).catch((error) => {
      process.stderr.write('harness: ' + error.message + '\\n');
      process.exitCode = 1;
    });
    ${throwUncaught ? "setTimeout(() => { const error = new Error('sensitive bootstrap message'); error.name = 'BootstrapFault'; error.code = 'ECONNREFUSED'; throw error; }, 0);" : ''}
  `;

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [
      '-r', require.resolve('ts-node/register/transpile-only'),
      '-r', require.resolve('tsconfig-paths/register'),
      '-e', childScript,
      'backup-coverage-c3.lifecycle-test',
    ], {
      cwd: path.resolve(__dirname, '../..'),
      env: {
        ...process.env,
        NODE_PATH: path.resolve(require.resolve('@nestjs/core'), '../../..'),
        BACKUP_CLI_DIAGNOSTICS: 'true',
        NEST_DEBUG: failNestProvider ? 'true' : 'false',
      },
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

  function expectOrderedMarkers(stderr: string, markers: string[]): void {
    const positions = markers.map((marker) => stderr.indexOf(`C3_DIAG ${marker} `));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  }

  it('exits naturally after app.close on success', async () => {
    const result = await runIsolatedCli();

    expect(result.code).toBe(0);
    expect(result.stdout.trimStart()).toMatch(/^\{/);
    expect(JSON.parse(result.stdout.trim()).c3Verified).toBe(true);
    expect(result.stdout).not.toContain('C3_BACKUP_RESULT=');
    expectOrderedMarkers(result.stderr, [
      'CLI_START', 'APP_CREATED', 'BACKUP_START', 'BACKUP_DONE',
      'APP_CLOSE_START', 'APP_CLOSE_DONE', 'POST_CLOSE_T250', 'BEFORE_EXIT', 'EXIT',
    ]);
    expect(result.stderr).toContain('code=0');
  });

  it('closes the app and exits naturally on backup failure', async () => {
    const result = await runIsolatedCli(true);

    expect(result.code).toBe(1);
    expect(result.stderr).toContain('C3_FAILURE name=Error code=42P01');
    expectOrderedMarkers(result.stderr, [
      'CLI_START', 'APP_CREATED', 'BACKUP_START',
      'APP_CLOSE_START', 'APP_CLOSE_DONE', 'POST_CLOSE_T250', 'BEFORE_EXIT', 'EXIT',
    ]);
    expect(result.stderr).toContain('code=1');
  });

  it('reports a bootstrap failure before app creation and preserves the process failure', async () => {
    const result = await runIsolatedCli(false, true);

    expect(result.code).toBe(1);
    expect(result.stderr).toContain('C3_DIAG CLI_START');
    expect(result.stderr).not.toContain('C3_DIAG APP_CREATED');
    expect(result.stderr).not.toContain('C3_DIAG APP_CLOSE_START');
    expect(result.stderr).toContain('C3_FAILURE name=Error code=UNAVAILABLE');
    expect(result.stderr).toContain('harness: isolated bootstrap failure');
  });

  it('surfaces a real Nest provider initialization error to the C3 bootstrap diagnostic', async () => {
    const result = await runIsolatedCli(false, false, false, false, true);

    expect(result.code).toBe(1);
    expect(result.stderr).toContain('C3_DIAG CLI_START');
    expect(result.stderr).not.toContain('C3_DIAG APP_CREATED');
    expect(result.stderr).not.toContain('C3_DIAG BACKUP_START');
    expect(result.stderr).toContain('C3_FAILURE name=Error code=42P01');
  });

  it('captures uncaught bootstrap errors without changing the process exit', async () => {
    const result = await runIsolatedCli(false, false, false, true);

    expect(result.code).toBe(1);
    expect(result.stderr).toContain('C3_DIAG CLI_START');
    expect(result.stderr).not.toContain('C3_DIAG APP_CREATED');
    expect(result.stderr).toContain('C3_FAILURE name=BootstrapFault code=ECONNREFUSED');
    const failureMarker = result.stderr.split('\n').find((line) => line.startsWith('C3_FAILURE '));
    expect(failureMarker).toBe('C3_FAILURE name=BootstrapFault code=ECONNREFUSED');
    expect(result.stderr).toMatch(/C3_DIAG EXIT .+ code=1/);
  });

  it('reports a close failure after the close stage without exposing its message', async () => {
    const result = await runIsolatedCli(false, false, true);

    expect(result.code).toBe(1);
    expectOrderedMarkers(result.stderr, [
      'CLI_START', 'APP_CREATED', 'BACKUP_START', 'BACKUP_DONE', 'APP_CLOSE_START',
    ]);
    expect(result.stderr).toContain('C3_FAILURE name=Error code=ECONNRESET');
    expect(result.stderr).not.toContain('C3_DIAG APP_CLOSE_DONE');
  });
});
