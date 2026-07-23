const { existsSync, readFileSync, unlinkSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { spawnSync } = require('node:child_process');
const { connect } = require('node:net');

const statePath = join(tmpdir(), 'pubsystem-playwright-next-server.json');

async function responds(baseURL) {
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
  if (!existsSync(statePath)) return;
  const { pid, baseURL } = JSON.parse(readFileSync(statePath, 'utf8'));
  try {
    try { process.kill(pid); } catch {}
    const deadline = Date.now() + 5_000;
    while (Date.now() < deadline && await responds(baseURL)) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    if (await responds(baseURL) && process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(pid), '/T'], { stdio: 'ignore' });
    }
  } finally {
    try { unlinkSync(statePath); } catch {}
  }
};
