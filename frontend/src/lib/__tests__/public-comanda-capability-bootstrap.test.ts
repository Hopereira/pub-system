import {
  bootstrapPublicComandaCapabilityFromHash,
  parsePublicComandaCapabilityToken,
} from '../public-comanda-capability-bootstrap';

const makeToken = (payload: Record<string, unknown>, signature = 'fake-signature') => {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${encoded}.${Buffer.from(signature).toString('base64url')}`;
};

const validPayload = (comandaId = 'comanda-a', exp = Math.floor(Date.now() / 1000) + 3600) => ({
  tenantId: 'tenant-a',
  comandaId,
  scope: 'public_comanda',
  iat: Math.floor(Date.now() / 1000),
  exp,
});

describe('public comanda capability bootstrap', () => {
  beforeEach(() => {
    sessionStorage.clear();
    window.history.replaceState({}, '', '/acesso-cliente/comanda-a?source=qr');
  });

  it('stores a valid bound token and derives expiry from exp', () => {
    const token = makeToken(validPayload());
    window.history.replaceState({}, '', `/acesso-cliente/comanda-a?source=qr#cap=${encodeURIComponent(token)}`);

    const result = bootstrapPublicComandaCapabilityFromHash('comanda-a');

    expect(result.status).toBe('STORED');
    expect(result.expiresAt).toBe(new Date(validPayload().exp * 1000).toISOString());
    expect(sessionStorage.getItem('public_comanda_capability:comanda-a')).toContain(token);
    expect(window.location.href).toBe('http://localhost/acesso-cliente/comanda-a?source=qr');
  });

  it.each([
    'not-a-token',
    'one.two.three',
    '%%%'.concat('.fake'),
    `${Buffer.from('{"scope":"public_comanda"}').toString('base64url')}.fake`,
  ])('rejects malformed token %s without throwing', (token) => {
    window.history.replaceState({}, '', `/acesso-cliente/comanda-a#cap=${encodeURIComponent(token)}`);

    expect(bootstrapPublicComandaCapabilityFromHash('comanda-a').status).toBe('REJECTED');
    expect(window.location.hash).toBe('');
    expect(sessionStorage.getItem('public_comanda_capability:comanda-a')).toBeNull();
  });

  it('rejects wrong comanda, scope and expired payloads', () => {
    const wrongComanda = makeToken(validPayload('comanda-b'));
    const wrongScope = makeToken({ ...validPayload(), scope: 'other' });
    const expired = makeToken(validPayload('comanda-a', Math.floor(Date.now() / 1000) - 1));

    for (const token of [wrongComanda, wrongScope, expired]) {
      window.history.replaceState({}, '', `/acesso-cliente/comanda-a#cap=${encodeURIComponent(token)}`);
      expect(bootstrapPublicComandaCapabilityFromHash('comanda-a').status).toBe('REJECTED');
    }
  });

  it('preserves valid stored capability when a fragment is invalid', () => {
    const oldToken = makeToken(validPayload());
    sessionStorage.setItem('public_comanda_capability:comanda-a', JSON.stringify({
      version: 1,
      token: oldToken,
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    }));
    window.history.replaceState({}, '', '/acesso-cliente/comanda-a#cap=bad');

    expect(bootstrapPublicComandaCapabilityFromHash('comanda-a').status).toBe('REJECTED');
    expect(sessionStorage.getItem('public_comanda_capability:comanda-a')).toContain(oldToken);
  });

  it('replaces a valid stored capability with a valid reissue', () => {
    const newToken = makeToken(validPayload());
    window.history.replaceState({}, '', `/acesso-cliente/comanda-a#cap=${encodeURIComponent(newToken)}`);

    expect(bootstrapPublicComandaCapabilityFromHash('comanda-a').status).toBe('STORED');
    expect(sessionStorage.getItem('public_comanda_capability:comanda-a')).toContain(newToken);
  });

  it('does not mutate storage or URL without a capability fragment', () => {
    const before = window.location.href;
    expect(bootstrapPublicComandaCapabilityFromHash('comanda-a').status).toBe('ABSENT');
    expect(window.location.href).toBe(before);
  });

  it('removes the fragment and remains nonfatal when storage is unavailable', () => {
    const token = makeToken(validPayload());
    const originalStorage = window.sessionStorage;
    const failingStorage = {
      ...originalStorage,
      setItem: () => { throw new Error('storage unavailable'); },
    } as unknown as Storage;
    Object.defineProperty(window, 'sessionStorage', { configurable: true, value: failingStorage });
    window.history.replaceState({}, '', `/acesso-cliente/comanda-a#cap=${encodeURIComponent(token)}`);

    expect(bootstrapPublicComandaCapabilityFromHash('comanda-a').status).toBe('STORAGE_FAILED');
    expect(window.location.hash).toBe('');
    Object.defineProperty(window, 'sessionStorage', { configurable: true, value: originalStorage });
  });

  it('does not claim browser HMAC verification', () => {
    expect(parsePublicComandaCapabilityToken(makeToken(validPayload()), 'comanda-a')).not.toBeNull();
  });

  it.each([
    { tenantId: '', iat: 1, exp: 2 },
    { tenantId: 'tenant-a', iat: 1.5, exp: 2 },
    { tenantId: 'tenant-a', iat: 1, exp: 2.5 },
    { tenantId: 'tenant-a', iat: 1, exp: Number.NaN },
    { tenantId: 'tenant-a', iat: 1, exp: Number.MAX_SAFE_INTEGER + 1 },
  ])('rejeita payload estrutural inválido %#', (overrides) => {
    const token = makeToken({ ...validPayload('comanda-a'), ...overrides, exp: overrides.exp });
    expect(parsePublicComandaCapabilityToken(token, 'comanda-a')).toBeNull();
  });

  it('rejeita explicitamente token B na rota A e remove o hash', () => {
    const token = makeToken(validPayload('comanda-b'));
    window.history.replaceState({}, '', `/acesso-cliente/comanda-a?source=qr#cap=${encodeURIComponent(token)}`);

    expect(bootstrapPublicComandaCapabilityFromHash('comanda-a').status).toBe('REJECTED');
    expect(window.location.hash).toBe('');
    expect(window.location.search).toBe('?source=qr');
    expect(sessionStorage.getItem('public_comanda_capability:comanda-a')).toBeNull();
  });

  it.each([
    '#cap=token-a&cap=token-b',
    '#cap=token-a&other=value',
  ])('rejeita fragmento duplicado ou com chave adicional: %s', (hash) => {
    window.history.replaceState({}, '', `/acesso-cliente/comanda-a${hash}`);
    expect(bootstrapPublicComandaCapabilityFromHash('comanda-a').status).toBe('REJECTED');
    expect(window.location.hash).toBe('');
    expect(sessionStorage.getItem('public_comanda_capability:comanda-a')).toBeNull();
  });
});
