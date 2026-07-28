jest.mock('axios', () => ({ __esModule: true, default: { create: jest.fn(), post: jest.fn() } }));
jest.mock('axios-retry', () => {
  const retry = jest.fn();
  retry.exponentialDelay = jest.fn();
  retry.isNetworkOrIdempotentRequestError = jest.fn();
  return { __esModule: true, default: retry };
});

describe('authenticated api multi-session refresh guard', () => {
  let responseRejected: (error: unknown) => Promise<unknown>;
  let publicRejected: (error: unknown) => Promise<unknown>;

  beforeEach(async () => {
    jest.resetModules();
    sessionStorage.clear();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    const axios = (await import('axios')).default as any;
    const responseUse = jest.fn((_ok, rejected) => { responseRejected = rejected; return 1; });
    const publicResponseUse = jest.fn((_ok, rejected) => { publicRejected = rejected; return 2; });
    const create = jest.fn()
      .mockReturnValueOnce({ interceptors: { request: { use: jest.fn() }, response: { use: responseUse } } })
      .mockReturnValueOnce({ interceptors: { request: { use: jest.fn() }, response: { use: publicResponseUse } } });
    axios.create.mockImplementation(create);
    axios.post.mockResolvedValue({ data: { access_token: 'new-token' } });
    await import('../api');
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  it('rejects 401 without a tab token without refresh or redirect loop', async () => {
    await expect(responseRejected({ config: { url: '/secure' }, response: { status: 401, data: {} } })).rejects.toThrow('Sessão ausente nesta aba');
    expect((await import('axios')).default.post).not.toHaveBeenCalled();
    expect(sessionStorage.getItem('access_token')).toBeNull();
  });

  it('settles concurrent 401 requests without refresh when the tab has no token', async () => {
    const error = { config: { url: '/secure' }, response: { status: 401, data: {} } };
    const results = await Promise.race([
      Promise.allSettled([responseRejected(error), responseRejected(error), responseRejected(error)]),
      new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error('interceptor left a pending request')), 100)),
    ]);
    expect(results.every((result) => result.status === 'rejected')).toBe(true);
    expect((await import('axios')).default.post).not.toHaveBeenCalled();
  });

  it('preserves current token-present behavior: clears tab token and redirects without refresh', async () => {
    sessionStorage.setItem('access_token', 'token-de-teste');
    await expect(responseRejected({ config: { url: '/secure' }, response: { status: 401, data: {} } })).rejects.toThrow('Sessão expirada');
    expect(sessionStorage.getItem('access_token')).toBeNull();
    expect((await import('axios')).default.post).not.toHaveBeenCalled();
  });

  it('does not apply refresh behavior to publicApi 401', async () => {
    await expect(publicRejected({ config: { url: '/funcionarios/check-first-access' }, response: { status: 401, data: {} } })).rejects.toBeDefined();
    expect((await import('axios')).default.post).not.toHaveBeenCalled();
    expect(sessionStorage.getItem('access_token')).toBeNull();
  });
});
