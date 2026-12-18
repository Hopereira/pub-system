'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const unitRoot = path.resolve(__dirname, '..');
const wrapper = path.join(unitRoot, 'after', 'frontend', 'op41-sanitized-playwright.cjs');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'op41-sanitizer-'));
const fakeCli = path.join(temp, 'node_modules', '@playwright', 'test', 'cli.js');
const markers = [
  'FAKE_COOKIE_VALUE_9f8e7d',
  'FAKE_SESSION_ID_1234567890',
  'https://sensitive.example.invalid/path?query=hidden',
  'FAKE_REQUEST_HEADER_BEARER',
  'FAKE_RESPONSE_BODY_PRIVATE',
  'FAKE_PAGE_TEXT_PRIVATE',
  'FAKE_ATTACHMENT_PRIVATE',
];

try {
  fs.mkdirSync(path.dirname(fakeCli), { recursive: true });
  fs.writeFileSync(fakeCli, [
    "process.stdout.write('raw stdout ' + " + JSON.stringify(markers[0]) + " + '\\n');",
    "process.stderr.write('raw stderr ' + " + JSON.stringify(markers[1]) + " + '\\n');",
    "process.stdout.write('OP41_SAFE_REPORT|case_1|failed|7\\n');",
    "process.stdout.write('OP41_SAFE_REPORT|summary|failed|cases=1|passed=0|failed=1|timedOut=0|skipped=0|interrupted=0\\n');",
    'process.exitCode = 1;',
  ].join('\n'));
  const result = spawnSync(process.execPath, [wrapper], { cwd: temp, encoding: 'utf8', timeout: 10_000 });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /OP41_SAFE_REPORT\|case_1\|failed\|7/);
  assert.match(result.stdout, /OP41_SAFE_REPORT\|summary\|failed\|cases=1/);
  assert.match(result.stdout, /OP41_SANITIZED_RUNNER\|exit=1\|summary_seen=true/);
  assert.equal(result.stderr, '');
  for (const marker of markers) assert.equal(result.stdout.includes(marker), false, `runner forwarded a synthetic marker: ${marker}`);
  process.stdout.write('runner filter fixture check: PASS\n');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
