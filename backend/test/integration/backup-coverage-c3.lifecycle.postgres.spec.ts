import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import * as path from 'node:path';
import { tmpdir } from 'node:os';
import { Client } from 'pg';

type CliResult = {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  watchdogTriggered: boolean;
};

const CLI_TIMEOUT_MS = 30_000;

function runRealCli(backupDir: string): Promise<CliResult> {
  const backendDir = path.resolve(__dirname, '../..');
  const child = spawn(process.execPath, ['dist/src/scripts/backup-coverage-c3.js', '--daily'], {
    cwd: backendDir,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      BACKUP_CLI_DIAGNOSTICS: 'true',
      BACKUP_REQUIRE_GLOBAL_ARCHIVE: 'false',
      BACKUP_DIR: backupDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let watchdogTriggered = false;
    let forceKillTimer: NodeJS.Timeout | undefined;

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    const watchdog = setTimeout(() => {
      watchdogTriggered = true;
      child.kill('SIGTERM');
      forceKillTimer = setTimeout(() => child.kill('SIGKILL'), 5_000);
    }, CLI_TIMEOUT_MS);

    child.once('error', (error) => {
      clearTimeout(watchdog);
      if (forceKillTimer) clearTimeout(forceKillTimer);
      reject(error);
    });
    child.once('exit', (code, signal) => {
      clearTimeout(watchdog);
      if (forceKillTimer) clearTimeout(forceKillTimer);
      resolve({ code, signal, stdout, stderr, watchdogTriggered });
    });
  });
}

function hasMarker(stderr: string, name: string): boolean {
  return stderr.split(/\r?\n/).some((line) => line.includes(`C3_DIAG ${name}`));
}

function markerLine(stderr: string, name: string): string | undefined {
  return stderr.split(/\r?\n/).find((line) => line.includes(`C3_DIAG ${name}`));
}

function resultJson(stdout: string): { backupRunId: string } {
  const line = stdout
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .reverse()
    .find((entry) => entry.startsWith('{'));
  if (!line) throw new Error(`CLI did not emit a JSON result. stdout=${stdout}`);
  return JSON.parse(line) as { backupRunId: string };
}

async function cleanupBackupRun(backupRunId: string): Promise<void> {
  const client = new Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
  });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `DELETE FROM backup_coverage_memberships
       WHERE coverage_batch_id IN (
         SELECT id FROM backup_coverage_batches WHERE backup_run_id = $1
       )`,
      [backupRunId],
    );
    await client.query(
      `DELETE FROM backup_validation_events
       WHERE backup_record_id IN (
         SELECT id FROM backup_records WHERE backup_run_id = $1
       )`,
      [backupRunId],
    );
    await client.query('DELETE FROM backup_coverage_batches WHERE backup_run_id = $1', [backupRunId]);
    await client.query('DELETE FROM backup_records WHERE backup_run_id = $1', [backupRunId]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

describe('real C3 CLI lifecycle', () => {
  jest.setTimeout(CLI_TIMEOUT_MS + 15_000);

  it('exits naturally after the real application closes', async () => {
    const backupDir = await mkdtemp(path.join(process.env.RUNNER_TEMP || tmpdir(), 'pubsystem-c3-lifecycle-'));
    let backupRunId: string | undefined;

    try {
      const result = await runRealCli(backupDir);
      process.stderr.write(`C3_REGRESSION watchdog=${result.watchdogTriggered} code=${result.code} signal=${result.signal}\n${result.stderr}\n`);

      expect(result.watchdogTriggered).toBe(false);
      expect(result.signal).toBeNull();
      expect(result.code).toBe(0);
      for (const marker of [
        'CLI_START',
        'APP_CREATED',
        'BACKUP_START',
        'BACKUP_DONE',
        'APP_CLOSE_START',
        'APP_CLOSE_DONE',
        'POST_CLOSE_T250',
        'BEFORE_EXIT',
        'EXIT',
      ]) {
        expect(hasMarker(result.stderr, marker)).toBe(true);
      }
      const redisPort = process.env.REDIS_PORT || '6379';
      const postCloseLine = markerLine(result.stderr, 'POST_CLOSE_T250');
      expect(postCloseLine).toBeDefined();
      expect(postCloseLine ?? '').not.toContain(`${redisPort}x`);
      expect(result.stderr).toContain('C3_DIAG EXIT');
      expect(result.stderr).toContain('code=0');
      backupRunId = resultJson(result.stdout).backupRunId;
    } finally {
      if (backupRunId) await cleanupBackupRun(backupRunId);
      await rm(backupDir, { recursive: true, force: true });
    }
  });
});
