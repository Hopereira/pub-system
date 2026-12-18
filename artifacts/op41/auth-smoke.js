'use strict';

const LOCAL_ORIGINS = new Set([
  'https://localhost:3443',
]);

async function localFetch(url, init = {}) {
  const target = new URL(url);
  if (!LOCAL_ORIGINS.has(target.origin)) throw new Error('NON_LOOPBACK_TARGET_BLOCKED');
  const response = await fetch(target, { ...init, redirect: 'manual' });
  if (response.status >= 300 && response.status < 400) throw new Error('LOCAL_REDIRECT_BLOCKED');
  return response;
}

function secretsMasked(value) {
  const sensitive = /^(?:access[_-]?token|secret[_-]?key|webhook[_-]?secret)$/i;
  const visit = (item) => {
    if (!item || typeof item !== 'object') return false;
    return Object.entries(item).every(([key, child]) => {
      if (sensitive.test(key)) return child == null || child === '' || /^\*+/.test(String(child));
      return visit(child);
    });
  };
  return visit(value);
}

async function main() {
  const email = process.env.E2E_SUPERADMIN_EMAIL || '';
  const password = process.env.E2E_SUPERADMIN_PASSWORD || '';
  if (!email || !password || !/^[^@\s]+@[^@\s]+\.(?:local|test|invalid)$/i.test(email)) {
    process.stdout.write('{"credentialsAvailable":false}\n');
    return;
  }

  const origin = 'https://localhost:3443';
  const login = await localFetch(`${origin}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, senha: password }),
  });
  const loginBody = await login.json().catch(() => ({}));
  const token = loginBody.access_token;
  const role = loginBody.user?.cargo || loginBody.user?.role || loginBody.cargo || null;
  if (!login.ok || !token || role !== 'SUPER_ADMIN') {
    process.stdout.write(`${JSON.stringify({ loginStatus: login.status, superAdmin: false })}\n`);
    return;
  }

  const headers = { authorization: `Bearer ${token}` };
  const [profile, configs, identityCheck] = await Promise.all([
    localFetch(`${origin}/api/proxy/funcionarios/meu-perfil`, { headers }),
    localFetch(`${origin}/api/proxy/payments/admin/configs`, { headers }),
    localFetch(`${origin}/api/proxy/payments/admin/configs/mercado_pago/identity`, { headers }),
  ]);
  const cookies = login.headers.getSetCookie?.() || [];
  const paymentsPage = await localFetch(`${origin}/super-admin/pagamentos`, {
    headers: { cookie: cookies.join('; ') },
  });

  let identityRole = null;
  try {
    const profileBody = await profile.json();
    identityRole = profileBody?.cargo || profileBody?.role || profileBody?.funcionario?.cargo || null;
  } catch {}
  let identityCheckHasValidField = false;
  try {
    const checkBody = await identityCheck.json();
    identityCheckHasValidField = typeof checkBody?.valid === 'boolean' || typeof checkBody?.isValid === 'boolean';
  } catch {}
  let configCount = null;
  let configPayload = null;
  try {
    configPayload = await configs.json();
    const list = Array.isArray(configPayload) ? configPayload : configPayload?.data;
    configCount = Array.isArray(list) ? list.length : null;
  } catch {}
  const html = await paymentsPage.text();
  const pageRendered = paymentsPage.ok && html.toLowerCase().includes('pagamentos');
  process.stdout.write(`${JSON.stringify({
    loginStatus: login.status,
    superAdmin: role === 'SUPER_ADMIN',
    profileStatus: profile.status,
    identitySuperAdmin: identityRole === 'SUPER_ADMIN',
    gatewayConfigsStatus: configs.status,
    gatewayConfigsMasked: configs.status === 200 && secretsMasked(configPayload),
    gatewayConfigCount: configCount,
    gatewayIdentityStatus: identityCheck.status,
    gatewayIdentityHasValidity: identityCheckHasValidField,
    paymentsPageStatus: paymentsPage.status,
    paymentsPageRendered: pageRendered,
  })}\n`);
}

main().catch(() => {
  process.stdout.write('{"success":false,"failure":"AUTH_SMOKE_FAILED"}\n');
  process.exitCode = 1;
});
