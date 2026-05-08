'use client';

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from 'react';

const CONSENT_KEY = 'pub_cookie_consent_v1';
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
    const raw = localStorage.getItem(CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CookieConsent;
    if (parsed.version !== CONSENT_VERSION) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function CookieConsentProvider({ children }: { children: ReactNode }) {
  const [consent, setConsent] = useState<CookieConsent | null>(null);

  useEffect(() => {
    setConsent(readConsentFromStorage());

    const handleUpdate = (event: Event) => {
      const customEvent = event as CustomEvent<CookieConsent>;
      setConsent(customEvent.detail ?? readConsentFromStorage());
    };

    window.addEventListener('cookieConsentUpdated', handleUpdate);
    return () => window.removeEventListener('cookieConsentUpdated', handleUpdate);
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
