/** @jest-environment jsdom */
import api from '@/services/api';
import { saveConsentToStorage } from './CookieBanner';

jest.mock('@/services/api', () => ({
  __esModule: true,
  default: { post: jest.fn().mockResolvedValue({}) },
}));

describe('saveConsentToStorage', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    jest.clearAllMocks();
  });

  const preferences = { functional: true, analytics: false, marketing: false };

  it('keeps anonymous consent in localStorage without a server request', () => {
    saveConsentToStorage(preferences);

    expect(localStorage.getItem('pub_cookie_consent_v1')).toContain('"functional":true');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('sends authenticated account preferences while keeping localStorage', () => {
    sessionStorage.setItem('access_token', 'synthetic-test-token');

    saveConsentToStorage(preferences);

    expect(JSON.parse(localStorage.getItem('pub_cookie_consent_v1')!)).toMatchObject({
      essential: true,
      functional: true,
      analytics: false,
      marketing: false,
      version: '1.0',
    });
    expect(api.post).toHaveBeenCalledWith('/legal/cookie-consent', {
      essential: true,
      functional: true,
      analytics: false,
      marketing: false,
      consentVersion: '1.0',
    });
  });
  it('keeps consent persisted when authenticated account sync rejects', async () => {
    sessionStorage.setItem('access_token', 'synthetic-test-token');
    (api.post as jest.Mock).mockRejectedValueOnce(new Error('synthetic unavailable'));

    saveConsentToStorage(preferences);
    await Promise.resolve();

    expect(JSON.parse(localStorage.getItem('pub_cookie_consent_v1')!)).toMatchObject({
      essential: true,
      functional: true,
      analytics: false,
      marketing: false,
      version: '1.0',
    });
    expect(api.post).toHaveBeenCalledTimes(1);
  });
});
