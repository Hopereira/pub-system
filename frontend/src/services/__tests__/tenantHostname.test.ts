/** @jest-environment node */

jest.mock('axios', () => ({ __esModule: true, default: { create: jest.fn(), post: jest.fn() } }));
jest.mock('axios-retry', () => {
  const retry = jest.fn();
  retry.exponentialDelay = jest.fn();
  retry.isNetworkOrIdempotentRequestError = jest.fn();
  return { __esModule: true, default: retry };
});

describe('tenant hostname resolution', () => {
  let publicRequest: (config: any) => any;
  let originalWindow: unknown;

  beforeEach(async () => {
    jest.resetModules();
    originalWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      location: { hostname: 'pubsystem.com.br' },
    };

    const axios = (await import('axios')).default as any;
    const publicRequestUse = jest.fn((fulfilled) => {
      publicRequest = fulfilled;
      return 1;
    });
    const create = jest.fn()
      .mockReturnValueOnce({
        interceptors: { request: { use: jest.fn() }, response: { use: jest.fn() } },
      })
      .mockReturnValueOnce({
        get: jest.fn(),
        post: jest.fn(),
        patch: jest.fn(),
        interceptors: {
          request: { use: publicRequestUse },
          response: { use: jest.fn() },
        },
      });
    axios.create.mockImplementation(create);
    await import('../api');
  });

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  });

  it.each([
    ['localhost', null],
    ['127.0.0.1', null],
    ['pubsystem.com.br', null],
    ['www.pubsystem.com.br', null],
    ['api.pubsystem.com.br', null],
    ['pub-system.vercel.app', null],
    ['preview-123.vercel.app', null],
    ['tenant-a.pubsystem.com.br', 'tenant-a'],
  ])('resolves %s as %s', (hostname, expected) => {
    (globalThis as { window: { location: { hostname: string } } }).window.location.hostname = hostname;

    const { getTenantSlugFromHostname } = require('../api');

    expect(getTenantSlugFromHostname()).toBe(expected);
  });

  it('keeps an explicit tenant header on the apex host', () => {
    const config = { headers: { 'X-Tenant-ID': 'tenant-a' } };
    const { getTenantSlugFromHostname } = require('../api');

    expect(getTenantSlugFromHostname()).toBeNull();
    expect(publicRequest(config).headers['X-Tenant-ID']).toBe('tenant-a');
  });
});
