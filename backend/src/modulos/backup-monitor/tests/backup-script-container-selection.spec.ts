import { execFile } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

function toBashPath(filePath: string): string {
  if (process.platform !== 'win32') return filePath;
  return filePath.replace(/^([A-Za-z]):\\/, (_match, drive: string) => `/mnt/${drive.toLowerCase()}/`).replace(/\\/g, '/');
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function execBackupScript(input: {
  scriptPath: string;
  fakeBin: string;
  activeColorFile: string;
  execLog: string;
  runningContainers: string[];
}): Promise<void> {
  return new Promise((resolve, reject) => {
    const command = [
      `PATH=${shellQuote(`${toBashPath(input.fakeBin)}:/usr/bin:/bin`)}`,
      `BACKUP_ACTIVE_COLOR_FILE=${shellQuote(toBashPath(input.activeColorFile))}`,
      `BACKUP_DOCKER_EXEC_LOG=${shellQuote(toBashPath(input.execLog))}`,
      `RUNNING_CONTAINERS=${shellQuote(input.runningContainers.join(','))}`,
      'bash',
      shellQuote(toBashPath(input.scriptPath)),
      '--daily',
    ].join(' ');
    execFile('bash', ['-lc', command], { env: process.env }, (error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}

describe('scripts/backup.sh backend container selection', () => {
  jest.setTimeout(15_000);

  let tmpDir: string;
  let fakeBin: string;
  let activeColorFile: string;
  let execLog: string;
  const scriptPath = path.resolve(__dirname, '../../../../../scripts/backup.sh');

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-script-'));
    fakeBin = path.join(tmpDir, 'bin');
    activeColorFile = path.join(tmpDir, 'active-color');
    execLog = path.join(tmpDir, 'docker-exec.log');
    fs.mkdirSync(fakeBin, { recursive: true });
    const dockerPath = path.join(fakeBin, 'docker');
    fs.writeFileSync(dockerPath, `#!/usr/bin/env bash
set -euo pipefail
if [ "$1" = "inspect" ]; then
  candidate="\${@: -1}"
  case ",\${RUNNING_CONTAINERS:-}," in
    *,"\${candidate}",*) echo true; exit 0 ;;
    *) echo false; exit 1 ;;
  esac
fi
if [ "$1" = "exec" ]; then
  echo "$2" > "\${BACKUP_DOCKER_EXEC_LOG}"
  exit 0
fi
exit 1
`);
    fs.chmodSync(dockerPath, 0o755);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  async function runWith(runningContainers: string[], activeColor?: string): Promise<string> {
    if (activeColor !== undefined) {
      fs.writeFileSync(activeColorFile, activeColor);
    }
    await execBackupScript({
      scriptPath,
      fakeBin,
      activeColorFile,
      execLog,
      runningContainers,
    });
    return fs.readFileSync(execLog, 'utf8').trim();
  }

  it.each([
    ['blue', ['pub-backend-blue', 'pub-backend-green'], 'pub-backend-blue'],
    ['green', ['pub-backend-blue', 'pub-backend-green'], 'pub-backend-green'],
    [undefined, ['pub-backend'], 'pub-backend'],
    ['yellow', ['pub-backend-green'], 'pub-backend-green'],
    ['green', ['pub-backend-blue'], 'pub-backend-blue'],
  ])('selects active or fallback container for active-color=%p', async (activeColor, running, expected) => {
    await expect(runWith(running, activeColor)).resolves.toBe(expected);
  });

  it('fails closed when no backend container is running', async () => {
    await expect(runWith([], 'green')).rejects.toThrow();
    expect(fs.existsSync(execLog)).toBe(false);
  });
});
