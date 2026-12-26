'use strict';

const assert = require('node:assert/strict');
const { authPreflight, REQUIRED_CASE_IDS } = require('../after/frontend/op41-auth-preflight.cjs');
const Reporter = require('../after/frontend/op41-sanitized-reporter.cjs');

const fakeEnv = {
  PLAYWRIGHT_BASE_URL: 'https://localhost:3443',
  E2E_ADMIN_EMAIL: 'FAKE_ADMIN_EMAIL', E2E_ADMIN_PASSWORD: 'FAKE_ADMIN_PASSWORD', E2E_TENANT_SLUG: 'fake-tenant',
  E2E_SUPERADMIN_EMAIL: 'FAKE_SUPERADMIN_EMAIL', E2E_SUPERADMIN_PASSWORD: 'FAKE_SUPERADMIN_PASSWORD',
  E2E_GARCOM_EMAIL: 'FAKE_GARCOM_EMAIL', E2E_GARCOM_PASSWORD: 'FAKE_GARCOM_PASSWORD',
  E2E_OTHER_TENANT_EMAIL: 'FAKE_OTHER_EMAIL', E2E_OTHER_TENANT_PASSWORD: 'FAKE_OTHER_PASSWORD', E2E_OTHER_TENANT_SLUG: 'fake-other',
};

const ok = authPreflight(fakeEnv);
assert.equal(ok.ok, true);
assert.deepEqual(ok.missingGroups, []);

const missingOtherTenant = { ...fakeEnv, E2E_OTHER_TENANT_PASSWORD: ' ' };
const missing = authPreflight(missingOtherTenant);
assert.equal(missing.ok, false);
assert.deepEqual(missing.missingGroups, ['other_tenant']);
assert.equal(authPreflight({ ...fakeEnv, PLAYWRIGHT_BASE_URL: 'http://localhost:3443' }).missingGroups.includes('runtime'), true);
assert.equal(REQUIRED_CASE_IDS.length, 6);

const titles = [
  'todas as abas do perfil compartilham a sessão HttpOnly e não expõem tokens',
  'BrowserContexts ADMIN e SUPER_ADMIN isolam cookie, token, CSRF, refresh e logout',
  'BrowserContexts independentes preservam refresh e logout seletivos',
  'GET ADMIN em voo falha fechado após troca de perfil e invalida a aba antiga',
  'aba Admin antiga não usa SID antigo nem ganha privilégios após troca para GARÇOM',
  'logout-all revoga os dois contextos do mesmo usuário e preserva outro tenant',
];
const markers = ['FAKE_COOKIE_VALUE_X1', 'FAKE_SESSION_ID_X2', 'https://fake.invalid/private', 'FAKE_HEADER_X3', 'FAKE_BODY_X4'];
const originalWrite = process.stdout.write;
let captured = '';
process.stdout.write = function capture(chunk) { captured += String(chunk); return true; };
try {
  const reporter = new Reporter();
  titles.forEach((title) => reporter.onTestEnd({ title }, { status: 'passed', duration: 3 }));
  reporter.onTestEnd({ title: markers.join(' ') }, { status: 'failed', duration: 4, error: { message: markers.join(' ') } });
  reporter.onEnd({ status: 'passed' });
  const incomplete = new Reporter();
  titles.slice(0, 5).forEach((title) => incomplete.onTestEnd({ title }, { status: 'passed', duration: 1 }));
  incomplete.onTestEnd({ title: titles[5] }, { status: 'skipped', duration: 0 });
  incomplete.onEnd({ status: 'passed' });
} finally {
  process.stdout.write = originalWrite;
}
assert.match(captured, /OP41_SAFE_REPORT\|rc02_logout_all_other_tenant\|passed\|3/);
assert.match(captured, /critical=pass/);
assert.match(captured, /OP41_SAFE_REPORT\|rc02_logout_all_other_tenant\|skipped\|0/);
assert.match(captured, /critical=fail/);
for (const marker of [...markers, ...titles]) assert.equal(captured.includes(marker), false, `reporter emitted a fictitious marker: ${marker}`);
process.stdout.write('preflight and critical-case reporter fixture check: PASS\n');
