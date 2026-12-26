const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const appRequire = createRequire(path.join(process.cwd(), 'package.json'));
const credentialPath = '/tmp/op41-superadmin-access.json';
let app;
let stage = 'environment';
const result = {
  databaseMatched: false,
  provisionStatus: null,
  activeLoginStatus: null,
  role: null,
  profileStatus: null,
  protectedConfigsStatus: null,
  credentialFileReady: false,
};

async function main() {
  if (process.env.DB_HOST !== 'pubsystem-op40-payment-pg'
    || process.env.DB_DATABASE !== 'pubsystem_op40_payment'
    || process.env.DB_PORT !== '5432') {
    throw new Error('DATABASE_TARGET_MISMATCH');
  }
  result.databaseMatched = true;
  if (fs.existsSync(credentialPath)) throw new Error('TEMP_CREDENTIAL_FILE_EXISTS');

  const email = `op41-superadmin-${crypto.randomUUID()}@example.invalid`;
  const password = crypto.randomBytes(32).toString('base64url');
  process.env.ENABLE_SETUP = 'true';
  process.env.SETUP_TOKEN = crypto.randomBytes(32).toString('hex');

  stage = 'bootstrap';
  const { NestFactory } = appRequire('@nestjs/core');
  const { SchedulerRegistry } = appRequire('@nestjs/schedule');
  const { AppModule } = appRequire(path.join(process.cwd(), 'dist/src/app.module'));
  app = await NestFactory.create(AppModule, { logger: false });
  await app.init();
  const scheduler = app.get(SchedulerRegistry, { strict: false });
  for (const [, job] of scheduler.getCronJobs()) job.stop();
  await app.listen(3101, '127.0.0.1');

  stage = 'provision';
  const setup = await fetch('http://127.0.0.1:3101/setup/super-admin', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email,
      senha: password,
      nome: 'Op41 Synthetic SUPER_ADMIN',
      setup_token: process.env.SETUP_TOKEN,
    }),
  });
  result.provisionStatus = setup.status;
  if (!setup.ok) throw new Error('PROVISION_ENDPOINT_REJECTED');

  fs.writeFileSync(credentialPath, JSON.stringify({ email, password }, null, 2), { flag: 'wx', mode: 0o600 });
  result.credentialFileReady = true;

  stage = 'active-login';
  const login = await fetch('http://127.0.0.1:3000/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, senha: password }),
  });
  result.activeLoginStatus = login.status;
  const loginBody = await login.json().catch(() => ({}));
  const accessToken = loginBody.access_token || loginBody.accessToken;
  if (!login.ok || !accessToken) throw new Error('ACTIVE_LOGIN_FAILED');

  const authHeaders = { authorization: `Bearer ${accessToken}` };
  stage = 'profile';
  const profile = await fetch('http://127.0.0.1:3000/funcionarios/meu-perfil', { headers: authHeaders });
  result.profileStatus = profile.status;
  const profileBody = await profile.json().catch(() => ({}));
  result.role = profileBody.cargo || profileBody.role || profileBody.funcionario?.cargo || null;
  if (!profile.ok || result.role !== 'SUPER_ADMIN') throw new Error('ACTIVE_ROLE_NOT_SUPER_ADMIN');

  stage = 'protected-configs';
  const configs = await fetch('http://127.0.0.1:3000/payments/admin/configs', { headers: authHeaders });
  result.protectedConfigsStatus = configs.status;
  if (!configs.ok) throw new Error('PROTECTED_ROUTE_DENIED');
}

main()
  .catch(() => { result.failureStage = stage; result.ok = false; })
  .finally(async () => {
    try { await app?.close(); } catch {}
    delete process.env.SETUP_TOKEN;
    result.ok = result.databaseMatched
      && result.provisionStatus >= 200 && result.provisionStatus < 300
      && result.activeLoginStatus >= 200 && result.activeLoginStatus < 300
      && result.role === 'SUPER_ADMIN'
      && result.profileStatus === 200
      && result.protectedConfigsStatus === 200
      && result.credentialFileReady;
    process.stdout.write(`${JSON.stringify(result)}\n`);
    if (!result.ok) process.exitCode = 1;
  });
