import { sanitizeErrorPayload, sanitizeUrl } from '../client-error-reporter';

describe('client error URL safety', () => {
  it('removes fragments from absolute URLs', () => {
    expect(sanitizeUrl('https://host/acesso-cliente/a#cap=SECRET')).toBe('https://host/acesso-cliente/a');
    expect(sanitizeUrl('https://host/a?foo=1#anything')).toBe('https://host/a?foo=1');
  });

  it('redacts sensitive query params and removes fragments', () => {
    expect(sanitizeUrl('https://host/a?token=SECRET&foo=1#cap=SECRET')).toBe('https://host/a?token=REDACTED&foo=1');
  });

  it('removes fragments from relative fallback URLs', () => {
    expect(sanitizeUrl('/acesso-cliente/a#cap=SECRET')).toBe('/acesso-cliente/a');
  });

  it('sanitizes apiUrl fragments in error payloads', () => {
    expect(sanitizeErrorPayload({
      message: 'request failed',
      apiUrl: 'https://host/api/x#cap=SECRET',
    }).apiUrl).toBe('https://host/api/x');
  });
});
