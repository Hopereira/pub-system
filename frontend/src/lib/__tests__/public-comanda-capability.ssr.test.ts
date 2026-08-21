/** @jest-environment node */

import {
  getPublicComandaCapability,
  removePublicComandaCapability,
  storePublicComandaCapability,
} from '../public-comanda-capability';

describe('public comanda capability storage in SSR', () => {
  it('does not access browser storage when window is unavailable', () => {
    expect(typeof window).toBe('undefined');
    expect(storePublicComandaCapability(
      'comanda-1',
      'fake-capability-token',
      new Date(Date.now() + 60_000).toISOString(),
    )).toBe(false);
    expect(getPublicComandaCapability('comanda-1')).toBeNull();
    expect(() => removePublicComandaCapability('comanda-1')).not.toThrow();
  });
});
