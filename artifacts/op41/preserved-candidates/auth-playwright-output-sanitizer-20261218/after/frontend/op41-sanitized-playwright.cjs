'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');

const cwd = process.cwd();
const cli = path.join(cwd, 'node_modules', '@playwright', 'test', 'cli.js');
const config = path.join(cwd, '.op41-auth-runtime.playwright.config.ts');
const child = spawn(process.execPath, [cli, 'test', '--config', config], {
  cwd,
  env: process.env,
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});

// Drain all child output, forwarding only lines emitted by our fixed-format reporter.
// In particular, never forward Playwright errors, attachments, test titles, URLs,
// browser console output, response bodies, request headers, or process diagnostics.
let buffers = { stdout: '', stderr: '' };
let summarySeen = false;
function consume(stream, chunk) {
  buffers[stream] += chunk.toString('utf8');
  const lines = buffers[stream].split(/\r?\n/);
  buffers[stream] = lines.pop() || '';
  if (buffers[stream].length > 512) buffers[stream] = buffers[stream].slice(-512);
  for (const line of lines) {
    const match = /^OP41_SAFE_REPORT\|(case_\d+|summary)\|(passed|failed|timedOut|skipped|interrupted)\|(?:\d+|cases=\d+\|passed=\d+\|failed=\d+\|timedOut=\d+\|skipped=\d+\|interrupted=\d+)$/.exec(line);
    if (!match) continue;
    if (match[1] === 'summary') summarySeen = true;
    process.stdout.write(`${line}\n`);
  }
}

child.stdout.on('data', (chunk) => consume('stdout', chunk));
child.stderr.on('data', (chunk) => consume('stderr', chunk));
child.on('error', () => {
  process.stdout.write('OP41_SANITIZED_RUNNER|launch_error\n');
  process.exitCode = 2;
});
child.on('close', (code) => {
  process.stdout.write(`OP41_SANITIZED_RUNNER|exit=${Number.isInteger(code) ? code : 2}|summary_seen=${summarySeen}\n`);
  process.exitCode = Number.isInteger(code) ? code : 2;
});
