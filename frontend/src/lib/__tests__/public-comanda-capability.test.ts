import {
  getPublicComandaCapability,
  removePublicComandaCapability,
  storePublicComandaCapability,
} from '../public-comanda-capability';

describe('public comanda capability storage', () => {
  const comandaId = 'comanda-1';
  const token = 'fake-capability-token';
  const expiresAt = new Date(Date.now() + 60_000).toISOString();
  const storageKey = `public_comanda_capability:${comandaId}`;

  beforeEach(() => {
    sessionStorage.clear();
  });

  it('stores a versioned capability under the exact sessionStorage key', () => {
    expect(storePublicComandaCapability(comandaId, token, expiresAt)).toBe(true);
    expect(localStorage.length).toBe(0);
    expect(JSON.parse(sessionStorage.getItem(storageKey) ?? '')).toEqual({
      version: 1,
      token,
      expiresAt,
    });
    expect(getPublicComandaCapability(comandaId)).toBe(token);
  });

  it('removes expired capabilities when reading', () => {
    sessionStorage.setItem(storageKey, JSON.stringify({
      version: 1,
      token,
      expiresAt: new Date(Date.now() - 1).toISOString(),
    }));

    expect(getPublicComandaCapability(comandaId)).toBeNull();
    expect(sessionStorage.getItem(storageKey)).toBeNull();
  });

  it.each([
    ['malformed JSON', '{not-json}'],
    ['wrong version', JSON.stringify({ version: 2, token, expiresAt })],
    ['empty token', JSON.stringify({ version: 1, token: '', expiresAt })],
    ['invalid expiry', JSON.stringify({ version: 1, token, expiresAt: 'invalid' })],
  ])('removes %s entries', (_label, rawValue) => {
    sessionStorage.setItem(storageKey, rawValue);

    expect(getPublicComandaCapability(comandaId)).toBeNull();
    expect(sessionStorage.getItem(storageKey)).toBeNull();
  });

  it.each([
    ['empty id', '', token, expiresAt],
    ['empty token', comandaId, '', expiresAt],
    ['invalid expiry', comandaId, token, 'invalid'],
    ['expired expiry', comandaId, token, new Date(Date.now() - 1).toISOString()],
  ])('does not store %s input', (_label, id, value, expiry) => {
    expect(storePublicComandaCapability(id, value, expiry)).toBe(false);
    expect(sessionStorage.length).toBe(0);
  });

  it('removes a stored capability explicitly', () => {
    storePublicComandaCapability(comandaId, token, expiresAt);

    removePublicComandaCapability(comandaId);

    expect(sessionStorage.getItem(storageKey)).toBeNull();
  });

  it('is safe when sessionStorage operations throw', () => {
    const originalSessionStorage = Object.getOwnPropertyDescriptor(window, 'sessionStorage');
    Object.defineProperty(window, 'sessionStorage', {
      configurable: true,
      get: () => {
        throw new DOMException('Storage unavailable', 'SecurityError');
      },
    });

    expect(storePublicComandaCapability(comandaId, token, expiresAt)).toBe(false);
    expect(getPublicComandaCapability(comandaId)).toBeNull();
    expect(() => removePublicComandaCapability(comandaId)).not.toThrow();

    if (originalSessionStorage) {
      Object.defineProperty(window, 'sessionStorage', originalSessionStorage);
    }
  });

});
