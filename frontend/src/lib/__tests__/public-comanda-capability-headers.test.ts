import {
  getPublicComandaCapabilityHeaders,
  storePublicComandaCapability,
} from '../public-comanda-capability';

describe('public comanda capability headers', () => {
  const futureExpiry = new Date(Date.now() + 60_000).toISOString();

  beforeEach(() => {
    sessionStorage.clear();
  });

  it('returns the capability header for the requested comanda', () => {
    storePublicComandaCapability('comanda-a', 'token-a', futureExpiry);

    expect(getPublicComandaCapabilityHeaders('comanda-a')).toEqual({
      'X-Public-Comanda-Token': 'token-a',
    });
  });

  it('returns no headers when the requested comanda has no capability', () => {
    expect(getPublicComandaCapabilityHeaders('comanda-a')).toEqual({});
  });

  it('removes an expired capability and returns no headers', () => {
    const storageKey = 'public_comanda_capability:comanda-a';
    sessionStorage.setItem(storageKey, JSON.stringify({
      version: 1,
      token: 'expired-token',
      expiresAt: new Date(Date.now() - 1).toISOString(),
    }));

    expect(getPublicComandaCapabilityHeaders('comanda-a')).toEqual({});
    expect(sessionStorage.getItem(storageKey)).toBeNull();
  });

  it('removes malformed storage and returns no headers', () => {
    const storageKey = 'public_comanda_capability:comanda-a';
    sessionStorage.setItem(storageKey, '{not-json');

    expect(getPublicComandaCapabilityHeaders('comanda-a')).toEqual({});
    expect(sessionStorage.getItem(storageKey)).toBeNull();
  });

  it('does not cross-send capability A to comanda B', () => {
    storePublicComandaCapability('comanda-a', 'token-a', futureExpiry);

    expect(getPublicComandaCapabilityHeaders('comanda-b')).toEqual({});
  });

  it('sends only capability B when both comandas have capabilities', () => {
    storePublicComandaCapability('comanda-a', 'token-a', futureExpiry);
    storePublicComandaCapability('comanda-b', 'token-b', futureExpiry);

    expect(getPublicComandaCapabilityHeaders('comanda-b')).toEqual({
      'X-Public-Comanda-Token': 'token-b',
    });
  });

  it('does not throw or log when storage is unavailable', () => {
    const originalSessionStorage = window.sessionStorage;
    const consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

    Object.defineProperty(window, 'sessionStorage', {
      configurable: true,
      get: () => {
        throw new Error('storage unavailable');
      },
    });

    expect(() => getPublicComandaCapabilityHeaders('comanda-a')).not.toThrow();
    expect(getPublicComandaCapabilityHeaders('comanda-a')).toEqual({});
    expect(consoleSpy).not.toHaveBeenCalledWith(expect.stringContaining('token-a'));

    Object.defineProperty(window, 'sessionStorage', {
      configurable: true,
      value: originalSessionStorage,
    });
    consoleSpy.mockRestore();
  });
});
