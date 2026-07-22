const { spawn } = require('node:child_process');
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { connect } = require('node:net');

const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3001';
const statePath = join(tmpdir(), 'pubsystem-playwright-next-server.json');

async function responds() {
  const url = new URL(baseURL);
  const port = Number(url.port || 80);
  return new Promise((resolve) => {
    const socket = connect(port, url.hostname, () => {
      socket.destroy();
      resolve(true);
    });
    socket.setTimeout(2_000);
    socket.on('error', () => resolve(false));
    socket.on('timeout', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

module.exports = async () => {
  if (!baseURL.startsWith('http://localhost:3001')) return;
  if (await responds()) throw new Error(`Porta 3001 ja esta em uso antes do Playwright: ${baseURL}`);

  const mode = process.env.CI ? 'start' : 'dev';
  const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', mode, '--port', '3001'], {
    cwd: process.cwd(),
    stdio: 'ignore',
    windowsHide: true,
    detached: true,
  });
  child.unref();
  writeFileSync(statePath, JSON.stringify({ pid: child.pid, baseURL }));

  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    if (await responds()) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error(`Servidor Next nao respondeu em ${baseURL}`);
};
