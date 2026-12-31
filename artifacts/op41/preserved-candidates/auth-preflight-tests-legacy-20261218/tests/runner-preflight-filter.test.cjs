'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const unitRoot = path.resolve(__dirname, '..');
const wrapper = path.join(unitRoot, 'after', 'frontend', 'op41-sanitized-playwright.cjs');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'op41-auth-preflight-'));
const fakeCli = path.join(temp, 'node_modules', '@playwright', 'test', 'cli.js');
const marker = 'FAKE_CREDENTIAL_COOKIE_SESSION_VALUE';
const safeLines = [
  'OP41_SAFE_REPORT|rc02_profile_tabs|passed|1',
  'OP41_SAFE_REPORT|rc02_admin_superadmin_contexts|passed|1',
  'OP41_SAFE_REPORT|rc02_independent_contexts|passed|1',
  'OP41_SAFE_REPORT|rc02_inflight_admin_request|passed|1',
  'OP41_SAFE_REPORT|rc02_stale_admin_tab|passed|1',
  'OP41_SAFE_REPORT|rc02_logout_all_other_tenant|passed|1',
  'OP41_SAFE_REPORT|summary|passed|cases=6|passed=6|failed=0|timedOut=0|skipped=0|interrupted=0|critical=pass',
];
const requiredEnv = {
  PLAYWRIGHT_BASE_URL: 'https://localhost:3443',
  E2E_ADMIN_EMAIL: 'fake-admin', E2E_ADMIN_PASSWORD: 'fake-admin-password', E2E_TENANT_SLUG: 'fake-tenant',
  E2E_SUPERADMIN_EMAIL: 'fake-superadmin', E2E_SUPERADMIN_PASSWORD: 'fake-superadmin-password',
  E2E_GARCOM_EMAIL: 'fake-garcom', E2E_GARCOM_PASSWORD: 'fake-garcom-password',
  E2E_OTHER_TENANT_EMAIL: 'fake-other', E2E_OTHER_TENANT_PASSWORD: 'fake-other-password', E2E_OTHER_TENANT_SLUG: 'fake-other-tenant',
};

try {
  fs.mkdirSync(path.dirname(fakeCli), { recursive: true });
  fs.writeFileSync(fakeCli, [
    `process.stdout.write(${JSON.stringify(`RAW ${marker}\n`)});`,
    `process.stderr.write(${JSON.stringify(`RAW ${marker}\n`)});`,
    ...safeLines.map((line) => `process.stdout.write(${JSON.stringify(`${line}\n`)});`),
    'process.exitCode = 0;',
  ].join('\n'));
  const good = spawnSync(process.execPath, [wrapper], { cwd: temp, env: { ...requiredEnv, PATH: process.env.PATH, SystemRoot: process.env.SystemRoot }, encoding: 'utf8', timeout: 10_000 });
  assert.equal(good.status, 0);
  assert.match(good.stdout, /rc02_logout_all_other_tenant\|passed/);
  assert.match(good.stdout, /critical_pass=true/);
  assert.equal(good.stderr, '');
  assert.equal(good.stdout.includes(marker), false);

  const incomplete = spawnSync(process.execPath, [wrapper], { cwd: temp, env: { ...requiredEnv, E2E_OTHER_TENANT_PASSWORD: '', PATH: process.env.PATH, SystemRoot: process.env.SystemRoot }, encoding: 'utf8', timeout: 10_000 });
  assert.equal(incomplete.status, 2);
  assert.match(incomplete.stdout, /OP41_AUTH_PREFLIGHT\|failed\|missing_groups=1/);
  assert.equal(incomplete.stdout.includes(marker), false);

  fs.writeFileSync(fakeCli, safeLines.slice(0, -1).concat('OP41_SAFE_REPORT|summary|passed|cases=6|passed=5|failed=0|timedOut=0|skipped=1|interrupted=0|critical=fail').map((line) => `process.stdout.write(${JSON.stringify(`${line}\n`)});`).join('\n'));
  const skippedCritical = spawnSync(process.execPath, [wrapper], { cwd: temp, env: { ...requiredEnv, PATH: process.env.PATH, SystemRoot: process.env.SystemRoot }, encoding: 'utf8', timeout: 10_000 });
  assert.equal(skippedCritical.status, 2);
  assert.match(skippedCritical.stdout, /critical_pass=false/);
  assert.equal(skippedCritical.stdout.includes(marker), false);
  process.stdout.write('runner preflight and critical-case filter fixture check: PASS\n');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
