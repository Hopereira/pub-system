/** @jest-environment jsdom */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AnchorHTMLAttributes } from 'react';
import api from '@/services/api';
import { CookieBanner } from './CookieBanner';

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props}>{children}</a>,
}));

jest.mock('@/services/api', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn() },
}));

const consentRecord = {
  consent_version: '1.0',
  created_at: '2026-12-24T12:00:00.000Z',
  essential: true,
  functional: false,
  analytics: true,
  marketing: false,
};

describe('CookieBanner account consent journey', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    jest.clearAllMocks();
    (api.get as jest.Mock).mockResolvedValue({ data: null });
    (api.post as jest.Mock).mockResolvedValue({});
  });

  it('hydrates authenticated preferences from the account endpoint', async () => {
    sessionStorage.setItem('access_token', 'token-a');
    (api.get as jest.Mock).mockResolvedValueOnce({ data: consentRecord });

    render(<CookieBanner />);

    await waitFor(() => expect(localStorage.getItem('pub_cookie_consent_account_v1')).toContain('"analytics":true'));
    expect(api.get).toHaveBeenCalledWith('/legal/cookie-consent');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(localStorage.getItem('pub_cookie_consent_anon_v1')).toBeNull();
  });

  it('migrates legacy anonymous consent without changing the visitor choice', async () => {
    const legacy = {
      version: '1.0', timestamp: '2026-12-23T12:00:00.000Z', essential: true,
      functional: false, analytics: true, marketing: false,
    };
    localStorage.setItem('pub_cookie_consent_v1', JSON.stringify(legacy));

    render(<CookieBanner />);

    await waitFor(() => expect(localStorage.getItem('pub_cookie_consent_anon_v1')).toBe(JSON.stringify(legacy)));
    expect(localStorage.getItem('pub_cookie_consent_v1')).toBeNull();
  });

  it('hydrates on authTokenChanged and keeps anonymous choice separate', async () => {
    localStorage.setItem('pub_cookie_consent_anon_v1', JSON.stringify({
      version: '1.0', timestamp: '2026-12-23T12:00:00.000Z', essential: true,
      functional: true, analytics: false, marketing: false,
    }));
    render(<CookieBanner />);
    sessionStorage.setItem('access_token', 'token-a');
    (api.get as jest.Mock).mockResolvedValueOnce({ data: consentRecord });

    await act(async () => {
      window.dispatchEvent(new CustomEvent('authTokenChanged', { detail: { hasToken: true } }));
    });

    await waitFor(() => expect(localStorage.getItem('pub_cookie_consent_account_v1')).toContain('"analytics":true'));
    expect(localStorage.getItem('pub_cookie_consent_anon_v1')).toContain('"functional":true');
  });

  it('resets stale account cache and prompts when the account has no record', async () => {
    sessionStorage.setItem('access_token', 'token-b');
    localStorage.setItem('pub_cookie_consent_account_v1', JSON.stringify({
      version: '1.0', timestamp: '2026-12-23T12:00:00.000Z', essential: true,
      functional: false, analytics: true, marketing: true,
    }));

    render(<CookieBanner />);

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(localStorage.getItem('pub_cookie_consent_account_v1')).toBeNull();
  });

  it('shows GET failure and retries account hydration', async () => {
    sessionStorage.setItem('access_token', 'token-a');
    (api.get as jest.Mock)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ data: consentRecord });

    render(<CookieBanner />);

    expect(await screen.findByText('Não foi possível carregar as preferências da conta.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar carregar novamente' }));

    await waitFor(() => expect(localStorage.getItem('pub_cookie_consent_account_v1')).toContain('"analytics":true'));
    expect(screen.queryByText('Não foi possível carregar as preferências da conta.')).not.toBeInTheDocument();
  });

  it('keeps the dialog open on POST failure and retries the same account choice', async () => {
    sessionStorage.setItem('access_token', 'token-a');
    (api.post as jest.Mock).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({});

    render(<CookieBanner />);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Aceitar todos' }));

    expect(await screen.findByText('Não foi possível sincronizar suas preferências com a conta.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.post).toHaveBeenCalledTimes(2);
  });

  it('clears account cache on logout and leaves anonymous preferences intact', async () => {
    localStorage.setItem('pub_cookie_consent_anon_v1', JSON.stringify({
      version: '1.0', timestamp: '2026-12-23T12:00:00.000Z', essential: true,
      functional: true, analytics: false, marketing: false,
    }));
    localStorage.setItem('pub_cookie_consent_account_v1', JSON.stringify(consentRecord));
    sessionStorage.setItem('access_token', 'token-a');
    render(<CookieBanner />);

    await act(async () => {
      sessionStorage.removeItem('access_token');
      window.dispatchEvent(new CustomEvent('authTokenChanged', { detail: { hasToken: false } }));
    });

    expect(localStorage.getItem('pub_cookie_consent_account_v1')).toBeNull();
    expect(localStorage.getItem('pub_cookie_consent_anon_v1')).not.toBeNull();
  });
});
