/** @jest-environment node */
import { BFF_AUTH_TIMEOUT_MS, fetchBffAuth, networkErrorStatus, parseUpstreamResponse } from './bff-upstream-response';

describe('BFF upstream response parser', () => {
  it('does not parse an empty 204 and marks it bodyless', async () => {
    const parsed = await parseUpstreamResponse(new Response(null, { status: 204, headers: { 'content-type': 'application/json' } }));
    expect(parsed).toMatchObject({ isNoContent: true, payload: null });
  });

  it('preserves valid JSON and replaces invalid JSON safely', async () => {
    await expect(parseUpstreamResponse(new Response('{"ok":true}', { headers: { 'content-type': 'application/json' } })))
      .resolves.toMatchObject({ isJson: true, payload: { ok: true } });
    await expect(parseUpstreamResponse(new Response('{bad', { status: 500, headers: { 'content-type': 'application/json' } })))
      .resolves.toMatchObject({ payload: { statusCode: 500 } });
  });

  it('never returns HTML upstream as an error payload', async () => {
    const parsed = await parseUpstreamResponse(new Response('<html>523 origin down</html>', { status: 523, headers: { 'content-type': 'text/html' } }));
    expect(parsed.payload).toEqual({ statusCode: 523, message: 'O servidor está temporariamente indisponível. Tente novamente em alguns instantes.' });
  });

  it('classifies only AbortError as timeout', () => {
    expect(networkErrorStatus(Object.assign(new Error('aborted'), { name: 'AbortError' }))).toBe(504);
    expect(networkErrorStatus(Object.assign(new Error('fetch failed'), { code: 'ECONNREFUSED' }))).toBe(503);
  });

  it('aborts the auth fetch through its timeout controller and clears the timer', async () => {
    jest.useFakeTimers();
    const fetchMock = jest.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    }));
    global.fetch = fetchMock as typeof fetch;
    const promise = fetchBffAuth('http://backend.test/auth/login', { method: 'POST' });
    jest.advanceTimersByTime(BFF_AUTH_TIMEOUT_MS);
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(jest.getTimerCount()).toBe(0);
    jest.useRealTimers();
  });
});
