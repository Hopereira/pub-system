const fs = require('node:fs');

async function main() {
  const credentialFile = process.argv[2];
  if (!credentialFile) throw new Error('CREDENTIAL_FILE_ARGUMENT_REQUIRED');
  const { email, password } = JSON.parse(fs.readFileSync(credentialFile, 'utf8'));
  const result = { loginStatus: null, cookiesReceived: false, pageStatus: null, pageHasPaymentsUi: false, ok: false };

  const login = await fetch('http://localhost:3012/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, senha: password }),
  });
  result.loginStatus = login.status;
  const setCookies = login.headers.getSetCookie?.() || [];
  const rawSetCookie = login.headers.get('set-cookie') || '';
  const pairs = setCookies.length
    ? setCookies.map(value => value.split(';', 1)[0])
    : [...rawSetCookie.matchAll(/(?:^|,\s*)(access_token|__Secure-pubsystem-refresh-[a-f0-9-]+)=([^;,\s]*)/gi)]
      .map(match => `${match[1]}=${match[2]}`);
  const cookies = pairs.filter(value => value.startsWith('access_token=') || value.startsWith('__Secure-pubsystem-refresh-'));
  result.cookieNames = cookies.map(value => value.slice(0, value.indexOf('=')));
  result.cookiesReceived = cookies.some(value => value.startsWith('access_token='));

  if (login.ok && result.cookiesReceived) {
    const page = await fetch('http://localhost:3012/super-admin/pagamentos', {
      headers: { cookie: cookies.join('; ') },
      redirect: 'manual',
    });
    result.pageStatus = page.status;
    const html = await page.text();
    result.pageHasPaymentsUi = html.includes('Mercado Pago') || html.includes('super-admin/pagamentos');
  }

  result.ok = result.loginStatus >= 200 && result.loginStatus < 300
    && result.cookiesReceived && result.pageStatus === 200 && result.pageHasPaymentsUi;
  process.stdout.write(`${JSON.stringify(result)}\n`);
  if (!result.ok) process.exitCode = 1;
}

main().catch(() => {
  process.stdout.write('{"ok":false,"failure":"LOCAL_BFF_VALIDATION_FAILED"}\n');
  process.exitCode = 1;
});
