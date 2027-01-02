import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { C3_BACKUP_ENV_KEYS, C3_BACKUP_ENV_SCHEMA, C3BackupEnvironmentError, validateC3BackupEnvironment } from './c3-backup-environment';
import { formatC3BootstrapDiagnostic } from './backup-coverage-c3';
import { BadRequestException } from '@nestjs/common';
import { BACKUP_COVERAGE_SAFE_ERROR_CODES } from '../modulos/backup-monitor/entities/backup-coverage-batch.entity';

type ChildResult = {
  code: number | null;
  stderr: string;
  stdout: string;
};

function runIsolatedCli(shouldFail = false, failBootstrap = false, failClose = false, throwUncaught = false, failNestProvider = false, validateDefaultEnvironment = false, throwBusinessException = false): Promise<ChildResult> {
  const scriptPath = path.resolve(__dirname, 'backup-coverage-c3.ts');
  const childScript = `
    const { runCli } = require(${JSON.stringify(scriptPath)});
    const app = {
      get() {
        return {
          createBackup: async () => {
            ${throwBusinessException ? "throw new (require('@nestjs/common').BadRequestException)({ message: 'PRIVATE_SENTINEL', code: 'DUMP_FAILED' });" : shouldFail ? "const error = new Error('isolated backup failure'); error.code = '42P01'; throw error;" : "return { fileName: 'isolated.sql.gz', fileSizeBytes: 1, durationMs: 1, checksumSha256: 'a'.repeat(64), backupRunId: 'run', coverageBatchId: 'batch' };"}
          },
        };
      },
      close: async () => {
        ${failClose ? "const error = new Error('isolated close failure'); error.code = 'ECONNRESET'; throw error;" : ''}
      },
    };
    const invoke = ${validateDefaultEnvironment ? "runCli()" : "runCli(async () => {"}
    ${validateDefaultEnvironment ? '' : `
      ${failNestProvider ? "const { Module } = require('@nestjs/common'); const { NestFactory } = require('@nestjs/core'); class FailingProvider { constructor() { const error = new Error('isolated Nest provider failure'); error.code = '42P01'; throw error; } } class FailingModule {} Module({ providers: [FailingProvider] })(FailingModule); return NestFactory.createApplicationContext(FailingModule, { abortOnError: false, logger: ['error', 'warn', 'log', 'debug'] });" : throwUncaught ? "await new Promise(() => {});" : failBootstrap ? "throw new Error('isolated bootstrap failure');" : "return app;"}
    })`}
    invoke.catch(() => {
      process.stderr.write('harness: C3 operation failed\\n');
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
      env: validateDefaultEnvironment
        ? {
          PATH: process.env.PATH,
          NODE_ENV: 'production',
          BACKUP_CLI_DIAGNOSTICS: 'true',
          BACKUP_REQUIRE_GLOBAL_ARCHIVE: 'true',
        }
        : {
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

  it('preserves every coordinator safe error code in the sanitized CLI diagnostic', () => {
    for (const code of BACKUP_COVERAGE_SAFE_ERROR_CODES) {
      const error = new BadRequestException({ message: 'PRIVATE_SENTINEL', code });
      const marker = formatC3BootstrapDiagnostic(error, 'POST_BACKUP');
      const diagnostic = JSON.parse(marker.slice('C3_DIAGNOSTIC='.length));
      expect(diagnostic).toMatchObject({ phase: 'POST_BACKUP', code });
      expect(marker).not.toContain('PRIVATE_SENTINEL');
    }
  });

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
    expect(result.stderr).toContain('C3_FAILURE name=Error code=UNAVAILABLE phase=POST_BACKUP');
    expect(result.stderr).toContain('"phase":"POST_BACKUP"');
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
    expect(result.stderr).toContain('C3_FAILURE name=Error code=UNAVAILABLE phase=BOOTSTRAP');
    expect(result.stderr).toContain('"phase":"BOOTSTRAP"');
    expect(result.stderr).toContain('harness: C3 operation failed');
  });

  it('surfaces a real Nest provider initialization error to the C3 bootstrap diagnostic', async () => {
    const result = await runIsolatedCli(false, false, false, false, true);

    expect(result.code).toBe(1);
    expect(result.stderr).toContain('C3_DIAG CLI_START');
    expect(result.stderr).not.toContain('C3_DIAG APP_CREATED');
    expect(result.stderr).not.toContain('C3_DIAG BACKUP_START');
    expect(result.stderr).toContain('C3_FAILURE name=Error code=UNAVAILABLE phase=BOOTSTRAP');
  });

  it('captures uncaught bootstrap errors without changing the process exit', async () => {
    const result = await runIsolatedCli(false, false, false, true);

    expect(result.code).toBe(1);
    expect(result.stderr).toContain('C3_DIAG CLI_START');
    expect(result.stderr).not.toContain('C3_DIAG APP_CREATED');
    expect(result.stderr).toContain('C3_FAILURE name=BootstrapFault code=UNAVAILABLE phase=BOOTSTRAP');
    const failureMarker = result.stderr.split('\n').find((line) => line.startsWith('C3_FAILURE '));
    expect(failureMarker).toBe('C3_FAILURE name=BootstrapFault code=UNAVAILABLE phase=BOOTSTRAP');
    expect(result.stderr).toMatch(/C3_DIAG EXIT .+ code=1/);
  });

  it('reports a close failure after the close stage without exposing its message', async () => {
    const result = await runIsolatedCli(false, false, true);

    expect(result.code).toBe(1);
    expectOrderedMarkers(result.stderr, [
      'CLI_START', 'APP_CREATED', 'BACKUP_START', 'BACKUP_DONE', 'APP_CLOSE_START',
    ]);
    expect(result.stderr).toContain('C3_FAILURE name=Error code=UNAVAILABLE phase=POST_BACKUP');
    expect(result.stderr).not.toContain('C3_DIAG APP_CLOSE_DONE');
  });

  it('extracts an approved business code from a real HttpException response in actual CLI stderr', async () => {
    const result = await runIsolatedCli(false, false, false, false, false, false, true);

    expect(result.code).toBe(1);
    expect(result.stderr).toContain('C3_FAILURE name=BadRequestException code=DUMP_FAILED phase=POST_BACKUP');
    const marker = result.stderr.split('\n').find((line) => line.startsWith('C3_DIAGNOSTIC='));
    expect(marker).toBeDefined();
    const diagnostic = JSON.parse(marker!.slice('C3_DIAGNOSTIC='.length));
    expect(diagnostic).toMatchObject({ phase: 'POST_BACKUP', code: 'DUMP_FAILED' });
    expect(JSON.stringify(diagnostic)).not.toContain('PRIVATE_SENTINEL');
  });

  it('carries real CLI stderr through sanitizer, receipt v2, and workflow inspector', async () => {
    const result = await runIsolatedCli(false, false, false, false, false, false, true);
    expect(result.code).toBe(1);
    const repositoryRoot = path.resolve(__dirname, '../../..');
    const helperPath = path.join(repositoryRoot, 'scripts', 'op74-c3-sanitize-diagnostic.py');
    const workflowPath = path.join(repositoryRoot, '.github', 'workflows', 'op74-c3-inspect-receipt.yml');
    const receiptPath = path.join(tmpdir(), `op74-c3-receipt-${process.pid}-${Date.now()}.json`);
    const stderrPath = path.join(tmpdir(), `op74-c3-stderr-${process.pid}-${Date.now()}.log`);
    const python = process.platform === 'win32' ? 'python' : 'python3';

    try {
      writeFileSync(stderrPath, result.stderr, 'utf8');
      const sanitized = spawnSync(python, [helperPath, 'parse-marker', stderrPath], { encoding: 'utf8' });
      expect(sanitized.status).toBe(0);
      const diagnostic = JSON.parse(sanitized.stdout.trim());
      expect(diagnostic).toMatchObject({ phase: 'POST_BACKUP', code: 'DUMP_FAILED' });
      const receipt = {
        schemaVersion: 2,
        workflowRunId: '53227087074001',
        state: 'FAILED',
        stage: 'C3_COORDINATOR',
        exitCode: 1,
        diagnostic,
      };
      writeFileSync(receiptPath, JSON.stringify(receipt), 'utf8');

      const workflow = readFileSync(workflowPath, 'utf8');
      const workflowLines = workflow.split(/\r?\n/);
      const start = workflowLines.findIndex((line, index) => line.trim() === 'import json' && workflowLines[index + 1]?.trim() === 'import re');
      const end = workflowLines.findIndex((line, index) => index > start && line.trim() === 'PY');
      expect(start).toBeGreaterThanOrEqual(0);
      expect(end).toBeGreaterThan(start);
      const inspectorScript = workflowLines.slice(start, end).map((line) => line.replace(/^\s{10}/, '')).join('\n');
      const inspected = spawnSync(python, ['-', receiptPath, receipt.workflowRunId], {
        input: inspectorScript,
        encoding: 'utf8',
      });
      expect(inspected.status).toBe(0);
      expect(inspected.stdout.trim()).toContain('state=FAILED stage=C3_COORDINATOR exitCode=1 phase=POST_BACKUP category=C3_OPERATION');
      expect(inspected.stdout.trim()).toContain('code=DUMP_FAILED');
      expect(inspected.stdout).not.toContain('PRIVATE_SENTINEL');
    } finally {
      for (const filePath of [receiptPath, stderrPath]) {
        try { unlinkSync(filePath); } catch { /* temp file may not exist if setup failed */ }
      }
    }
  });

  it('preserves the original backup failure when app.close also fails', async () => {
    const result = await runIsolatedCli(true, false, true);

    expect(result.code).toBe(1);
    expect(result.stderr).toContain('C3_FAILURE name=Error code=UNAVAILABLE phase=POST_BACKUP');
    expect(result.stderr).toContain('C3_DIAG APP_CLOSE_FAILED');
    expect(result.stderr).toContain('preserving=original_failure');
    expect(result.stderr).not.toContain('ECONNRESET');
  });

  it('keeps the exported C3 key list exactly aligned with the Joi schema', () => {
    expect(C3_BACKUP_ENV_KEYS).toEqual(Object.keys(C3_BACKUP_ENV_SCHEMA.describe().keys ?? {}));
  });

  it('validates missing synthetic bootstrap settings and exposes only allowlisted names', () => {
    const error = (() => {
      try {
        validateC3BackupEnvironment({ NODE_ENV: 'production', BACKUP_REQUIRE_GLOBAL_ARCHIVE: 'true' });
      } catch (caught) {
        return caught;
      }
      throw new Error('Expected synthetic C3 env validation to fail');
    })();
    expect(error).toBeInstanceOf(C3BackupEnvironmentError);
    const diagnostic = formatC3BootstrapDiagnostic(error);
    expect(diagnostic).toContain('"category":"ENV_VALIDATION"');
    expect(diagnostic).toContain('"DB_HOST"');
    expect(diagnostic).toContain('"DB_PASSWORD"');
    expect(diagnostic).toContain('"GLOBAL_BACKUP_GCS_WRITE_ENABLED"');
    expect(diagnostic).not.toContain('JWT_SECRET');
  });

  it('allows isolated local lifecycle mode while keeping global archive configuration strict', () => {
    expect(() => validateC3BackupEnvironment({
      NODE_ENV: 'production',
      DB_HOST: 'localhost',
      DB_PORT: '5432',
      DB_USER: 'synthetic-user',
      DB_PASSWORD: 'synthetic-password',
      DB_DATABASE: 'synthetic-database',
      DB_SSL: 'false',
      BACKUP_DIR: '/tmp/c3-lifecycle-synthetic',
      BACKUP_REQUIRE_GLOBAL_ARCHIVE: 'false',
      BACKUP_CLI_DIAGNOSTICS: 'true',
    })).not.toThrow();

    let error: unknown;
    try {
      validateC3BackupEnvironment({
        NODE_ENV: 'production',
        DB_HOST: 'localhost',
        DB_PORT: '5432',
        DB_USER: 'synthetic-user',
        DB_PASSWORD: 'synthetic-password',
        DB_DATABASE: 'synthetic-database',
        DB_SSL: 'false',
        BACKUP_DIR: '/backups',
        BACKUP_REQUIRE_GLOBAL_ARCHIVE: 'true',
        BACKUP_CLI_DIAGNOSTICS: 'true',
      });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(C3BackupEnvironmentError);
    expect((error as C3BackupEnvironmentError).invalidKeys).toEqual(expect.arrayContaining([
      'GCS_BUCKET_NAME',
      'TENANT_RECOVERY_GCS_BUCKET_NAME',
      'TENANT_RECOVERY_GCS_KMS_KEY',
      'GLOBAL_BACKUP_GCS_WRITE_ENABLED',
      'GOOGLE_APPLICATION_CREDENTIALS',
    ]));
  });

  it('omits secret, URI, password, and customer sentinels from bootstrap diagnostics', () => {
    const error = new Error('JWT_SENTINEL postgres://db:PASSWORD_SENTINEL@host/customer=CUSTOMER_SENTINEL');
    Object.assign(error, { code: 'ECONNREFUSED', providerName: 'DataSource', moduleName: 'C3BackupModule' });
    const diagnostic = formatC3BootstrapDiagnostic(error);
    expect(diagnostic).toContain('"category":"CONNECTION"');
    expect(diagnostic).toContain('"provider":"DataSource"');
    expect(diagnostic).toContain('"module":"C3BackupModule"');
    for (const sentinel of ['JWT_SENTINEL', 'PASSWORD_SENTINEL', 'CUSTOMER_SENTINEL', 'postgres://']) {
      expect(diagnostic).not.toContain(sentinel);
    }
  });

  it('rejects synthetic missing env before importing a Nest module or starting backup', async () => {
    const result = await runIsolatedCli(false, false, false, false, false, true);

    expect(result.code).toBe(1);
    expect(result.stderr).toContain('C3_DIAG CLI_START');
    expect(result.stderr).toContain('"category":"ENV_VALIDATION"');
    expect(result.stderr).toContain('"DB_HOST"');
    expect(result.stderr).toContain('"DB_PASSWORD"');
    expect(result.stderr).toContain('"GLOBAL_BACKUP_GCS_WRITE_ENABLED"');
    expect(result.stderr).not.toContain('JWT_SECRET');
    expect(result.stderr).not.toContain('C3_DIAG APP_CREATED');
    expect(result.stderr).not.toContain('C3_DIAG BACKUP_START');
    expect(result.stderr).not.toContain('JWT_SENTINEL');
    expect(result.stderr).toContain('harness: C3 operation failed');
  });

  it('imports the C3 CLI without loading application or C3 modules', async () => {
    const scriptPath = path.resolve(__dirname, 'backup-coverage-c3.ts');
    const childScript = `
      const modulePath = ${JSON.stringify(scriptPath)};
      require(modulePath);
      const loaded = Object.keys(require.cache || {}).map((key) => key.replace(/\\\\/g, '/'));
      process.stdout.write(JSON.stringify({ app: loaded.some((key) => key.endsWith('/app.module.ts')), c3: loaded.some((key) => key.endsWith('/c3-backup.module.ts')) }));
    `;
    const result = await new Promise<ChildResult>((resolve, reject) => {
      const child = spawn(process.execPath, [
        '-r', require.resolve('ts-node/register/transpile-only'),
        '-r', require.resolve('tsconfig-paths/register'),
        '-e', childScript,
      ], { cwd: path.resolve(__dirname, '../..'), env: { PATH: process.env.PATH }, stdio: ['ignore', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString(); });
      child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
      child.once('error', reject);
      child.once('exit', (code) => resolve({ code, stdout, stderr }));
    });
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ app: false, c3: false });
  });
});
