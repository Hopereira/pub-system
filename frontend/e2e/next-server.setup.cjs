const { spawn } = require('node:child_process');
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3001';
const statePath = join(tmpdir(), 'pubsystem-playwright-next-server.json');

async function responds() {
  try {
    const res = await fetch(baseURL, { signal: AbortSignal.timeout(2_000) });
    return res.status >= 200;
  } catch {
    return false;
  }
}

module.exports = async () => {
  if (!baseURL.startsWith('http://localhost:3001')) return;
  if (await responds()) throw new Error(`Porta 3001 ja esta em uso antes do Playwright: ${baseURL}`);

  const mode = process.env.CI ? 'start' : 'dev';
  const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', mode, '--port', '3001'], {
    cwd: process.cwd(),
    stdio: 'ignore',
    windowsHide: true,
  });
  writeFileSync(statePath, JSON.stringify({ pid: child.pid, baseURL }));

  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    if (await responds()) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error(`Servidor Next nao respondeu em ${baseURL}`);
};
