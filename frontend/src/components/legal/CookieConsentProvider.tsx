'use client';

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from 'react';

const ANONYMOUS_CONSENT_KEY = 'pub_cookie_consent_anon_v1';
const LEGACY_CONSENT_KEY = 'pub_cookie_consent_v1';
const CONSENT_VERSION = '1.0';

export interface CookieConsent {
  version: string;
  timestamp: string;
  essential: true;
  functional: boolean;
  analytics: boolean;
  marketing: boolean;
}

interface CookieConsentContextValue {
  consent: CookieConsent | null;
  canUseAnalytics: () => boolean;
  canUseMarketing: () => boolean;
  canUseFunctionalCookies: () => boolean;
  isConsentGiven: () => boolean;
}

const CookieConsentContext = createContext<CookieConsentContextValue>({
  consent: null,
  canUseAnalytics: () => false,
  canUseMarketing: () => false,
  canUseFunctionalCookies: () => false,
  isConsentGiven: () => false,
});

function readConsentFromStorage(): CookieConsent | null {
  if (typeof window === 'undefined') return null;
  try {
    let raw = localStorage.getItem(ANONYMOUS_CONSENT_KEY);
    if (!raw) raw = localStorage.getItem(LEGACY_CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CookieConsent;
    if (parsed.version !== CONSENT_VERSION) return null;
    if (localStorage.getItem(ANONYMOUS_CONSENT_KEY) === null) {
      localStorage.setItem(ANONYMOUS_CONSENT_KEY, JSON.stringify(parsed));
      localStorage.removeItem(LEGACY_CONSENT_KEY);
    }
    return parsed;
  } catch {
    return null;
  }
}

export function CookieConsentProvider({ children }: { children: ReactNode }) {
  const [consent, setConsent] = useState<CookieConsent | null>(null);

  useEffect(() => {
    setConsent(sessionStorage.getItem('access_token') ? null : readConsentFromStorage());

    const handleUpdate = (event: Event) => {
      const customEvent = event as CustomEvent<CookieConsent>;
      setConsent(customEvent.detail === null ? null : (customEvent.detail ?? readConsentFromStorage()));
    };
    const handleAuthChanged = (event: Event) => {
      const hasToken = (event as CustomEvent<{ hasToken?: boolean }>).detail?.hasToken;
      setConsent(hasToken ? null : readConsentFromStorage());
    };

    window.addEventListener('cookieConsentUpdated', handleUpdate);
    window.addEventListener('authTokenChanged', handleAuthChanged);
    return () => {
      window.removeEventListener('cookieConsentUpdated', handleUpdate);
      window.removeEventListener('authTokenChanged', handleAuthChanged);
    };
  }, []);

  const canUseAnalytics = useCallback(() => consent?.analytics === true, [consent]);
  const canUseMarketing = useCallback(() => consent?.marketing === true, [consent]);
  const canUseFunctionalCookies = useCallback(
    () => consent?.functional === true,
    [consent],
  );
  const isConsentGiven = useCallback(() => consent !== null, [consent]);

  return (
    <CookieConsentContext.Provider
      value={{
        consent,
        canUseAnalytics,
        canUseMarketing,
        canUseFunctionalCookies,
        isConsentGiven,
      }}
    >
      {children}
    </CookieConsentContext.Provider>
  );
}

export function useCookieConsent(): CookieConsentContextValue {
  return useContext(CookieConsentContext);
}
