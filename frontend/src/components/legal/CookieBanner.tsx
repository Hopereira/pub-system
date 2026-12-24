'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import api from '@/services/api';
import { X, Settings, Cookie } from 'lucide-react';

const ANONYMOUS_CONSENT_KEY = 'pub_cookie_consent_anon_v1';
const ACCOUNT_CONSENT_KEY = 'pub_cookie_consent_account_v1';
const LEGACY_CONSENT_KEY = 'pub_cookie_consent_v1';
const CONSENT_VERSION = '1.0';

interface CookiePreferences {
  version: string;
  timestamp: string;
  essential: true;
  functional: boolean;
  analytics: boolean;
  marketing: boolean;
}

function loadConsentFromStorage(): CookiePreferences | null {
  if (typeof window === 'undefined') return null;
  try {
    const authenticated = Boolean(sessionStorage.getItem('access_token'));
    const key = authenticated ? ACCOUNT_CONSENT_KEY : ANONYMOUS_CONSENT_KEY;
    let raw = localStorage.getItem(key);
    if (!raw && !authenticated) raw = localStorage.getItem(LEGACY_CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CookiePreferences;
    if (parsed.version !== CONSENT_VERSION) return null;
    if (!authenticated && localStorage.getItem(ANONYMOUS_CONSENT_KEY) === null) {
      localStorage.setItem(ANONYMOUS_CONSENT_KEY, JSON.stringify(parsed));
      localStorage.removeItem(LEGACY_CONSENT_KEY);
      window.dispatchEvent(new CustomEvent('cookieConsentUpdated', { detail: parsed }));
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function saveConsentToStorage(prefs: Omit<CookiePreferences, 'essential' | 'timestamp' | 'version'>) {
  if (typeof window === 'undefined') return;
  const consent: CookiePreferences = {
    version: CONSENT_VERSION,
    timestamp: new Date().toISOString(),
    essential: true,
    functional: prefs.functional,
    analytics: prefs.analytics,
    marketing: prefs.marketing,
  };
  const authenticated = Boolean(sessionStorage.getItem('access_token'));
  localStorage.setItem(authenticated ? ACCOUNT_CONSENT_KEY : ANONYMOUS_CONSENT_KEY, JSON.stringify(consent));
  window.dispatchEvent(new CustomEvent('cookieConsentUpdated', { detail: consent }));

  // Keep anonymous visitors entirely client-side. Authenticated API calls use
  // the existing same-origin proxy and session token interceptor.
  if (authenticated) {
    await api.post('/legal/cookie-consent', {
      essential: consent.essential,
      functional: consent.functional,
      analytics: consent.analytics,
      marketing: consent.marketing,
      consentVersion: consent.version,
    });
  }
}

export function CookieBanner() {
  const [show, setShow] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [functional, setFunctional] = useState(true);
  const [analytics, setAnalytics] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [loadingConsent, setLoadingConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pendingPreferences, setPendingPreferences] = useState<Omit<CookiePreferences, 'essential' | 'timestamp' | 'version'> | null>(null);
  const requestVersion = useRef(0);
  const promptTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const resetPreferences = () => {
    setFunctional(true);
    setAnalytics(false);
    setMarketing(false);
  };

  const hydrateAccountConsent = async () => {
    if (!sessionStorage.getItem('access_token')) return;
    const version = ++requestVersion.current;
    localStorage.removeItem(ACCOUNT_CONSENT_KEY);
    window.dispatchEvent(new CustomEvent('cookieConsentUpdated', { detail: null }));
    resetPreferences();
    setShow(false);
    setSaveError(false);
    setPendingPreferences(null);
    setLoadingConsent(true);
    setLoadError(false);
    try {
      const response = await api.get('/legal/cookie-consent');
      if (version !== requestVersion.current || !sessionStorage.getItem('access_token')) return;
      const record = response.data;
      if (!record) {
        localStorage.removeItem(ACCOUNT_CONSENT_KEY);
        resetPreferences();
        window.dispatchEvent(new CustomEvent('cookieConsentUpdated', { detail: null }));
        setShow(true);
        return;
      }
      const consent: CookiePreferences = {
        version: record.consent_version,
        timestamp: new Date(record.created_at).toISOString(),
        essential: record.essential,
        functional: record.functional,
        analytics: record.analytics,
        marketing: record.marketing,
      };
      if (consent.version !== CONSENT_VERSION) {
        resetPreferences();
        setShow(true);
        return;
      }
      localStorage.setItem(ACCOUNT_CONSENT_KEY, JSON.stringify(consent));
      setFunctional(consent.functional);
      setAnalytics(consent.analytics);
      setMarketing(consent.marketing);
      window.dispatchEvent(new CustomEvent('cookieConsentUpdated', { detail: consent }));
    } catch {
      if (version !== requestVersion.current || !sessionStorage.getItem('access_token')) return;
      localStorage.removeItem(ACCOUNT_CONSENT_KEY);
      resetPreferences();
      window.dispatchEvent(new CustomEvent('cookieConsentUpdated', { detail: null }));
      setLoadError(true);
      setShow(true);
    } finally {
      if (version === requestVersion.current) setLoadingConsent(false);
    }
  };

  useEffect(() => {
    if (sessionStorage.getItem('access_token')) return;
    if (!loadConsentFromStorage()) {
      promptTimer.current = setTimeout(() => setShow(true), 800);
    }
    return () => {
      if (promptTimer.current) clearTimeout(promptTimer.current);
    };
  }, []);

  useEffect(() => {
    void hydrateAccountConsent();
    const onAuthChanged = (event: Event) => {
      const hasToken = (event as CustomEvent<{ hasToken?: boolean }>).detail?.hasToken;
      requestVersion.current += 1;
      if (promptTimer.current) clearTimeout(promptTimer.current);
      if (hasToken) {
        void hydrateAccountConsent();
      } else {
        localStorage.removeItem(ACCOUNT_CONSENT_KEY);
        window.dispatchEvent(new CustomEvent('cookieConsentUpdated', { detail: null }));
        setLoadError(false);
        setLoadingConsent(false);
        resetPreferences();
        const anonymousConsent = loadConsentFromStorage();
        if (anonymousConsent) {
          setFunctional(anonymousConsent.functional);
          setAnalytics(anonymousConsent.analytics);
          setMarketing(anonymousConsent.marketing);
          setShow(false);
        } else {
          setShow(true);
        }
      }
    };
    window.addEventListener('authTokenChanged', onAuthChanged);
    return () => window.removeEventListener('authTokenChanged', onAuthChanged);
  }, []);

  const retryHydration = () => void hydrateAccountConsent();

  const save = async (prefs: Omit<CookiePreferences, 'essential' | 'timestamp' | 'version'>) => {
    setPendingPreferences(prefs);
    setSaving(true);
    setSaveError(false);
    try {
      await saveConsentToStorage(prefs);
      setPendingPreferences(null);
      setShow(false);
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  };

  const acceptAll = () => {
    void save({ functional: true, analytics: true, marketing: true });
  };

  const rejectAll = () => {
    void save({ functional: false, analytics: false, marketing: false });
  };

  const saveCustom = () => {
    void save({ functional, analytics, marketing });
  };

  if (!show) return null;

  return (
    <div
      role="dialog"
      aria-label="Preferências de cookies"
      className="fixed bottom-0 left-0 right-0 z-50 p-4 md:p-6 animate-in slide-in-from-bottom duration-300"
    >
      <div className="max-w-4xl mx-auto bg-white rounded-xl shadow-2xl border border-gray-200">
        {!showDetails ? (
          <div className="p-5 md:p-6">
            <div className="flex items-start gap-3 mb-4">
              <Cookie className="h-6 w-6 text-amber-500 flex-shrink-0 mt-0.5" />
              <div className="flex-1">
                <h2 className="font-bold text-gray-900 text-base">Usamos cookies</h2>
                <p className="text-sm text-gray-600 mt-1">
                  Usamos cookies essenciais para o funcionamento da plataforma. Com sua permissão,
                  podemos usar cookies funcionais para melhorar sua experiência.
                  Veja nossa{' '}
                  <Link href="/politica-de-cookies" className="text-amber-600 underline hover:text-amber-700">
                    Política de Cookies
                  </Link>.
                </p>
              </div>
              <button
                onClick={rejectAll}
                className="text-gray-400 hover:text-gray-600 flex-shrink-0"
                aria-label="Rejeitar e fechar"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {saveError && (
              <div className="mb-3 flex items-center justify-between gap-3" role="alert">
                <p className="text-sm text-red-700">Não foi possível sincronizar suas preferências com a conta.</p>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={saving}
                  onClick={() => pendingPreferences && void save(pendingPreferences)}
                >
                  Tentar novamente
                </Button>
              </div>
            )}
            {loadError && (
              <div className="mb-3 flex items-center justify-between gap-3" role="alert">
                <p className="text-sm text-red-700">Não foi possível carregar as preferências da conta.</p>
                <Button variant="outline" size="sm" disabled={loadingConsent} onClick={retryHydration}>
                  {loadingConsent ? 'Carregando…' : 'Tentar carregar novamente'}
                </Button>
              </div>
            )}
            <div className="flex flex-wrap gap-2 justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowDetails(true)}
                className="text-xs"
              >
                <Settings className="mr-1 h-3 w-3" />
                Personalizar
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={rejectAll}
                disabled={saving}
                className="text-xs"
              >
                Recusar não essenciais
              </Button>
              <Button
                size="sm"
                onClick={acceptAll}
                disabled={saving}
                className="text-xs bg-amber-500 hover:bg-amber-600 text-black border-0"
              >
                Aceitar todos
              </Button>
            </div>
          </div>
        ) : (
          <div className="p-5 md:p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-bold text-gray-900">Gerenciar preferências de cookies</h2>
              <button
                onClick={() => setShowDetails(false)}
                className="text-gray-400 hover:text-gray-600"
                aria-label="Fechar detalhes"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 mb-5">
              <div className="flex items-start justify-between p-3 bg-gray-50 rounded-lg">
                <div className="flex-1 mr-4">
                  <p className="text-sm font-medium text-gray-900">Cookies Essenciais</p>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Necessários para autenticação e funcionamento básico. Não podem ser desativados.
                  </p>
                </div>
                <Switch checked={true} disabled aria-label="Cookies essenciais (sempre ativos)" />
              </div>

              <div className="flex items-start justify-between p-3 rounded-lg border">
                <div className="flex-1 mr-4">
                  <Label htmlFor="functional" className="text-sm font-medium text-gray-900 cursor-pointer">
                    Cookies Funcionais
                  </Label>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Preferências de tema e personalização da interface.
                  </p>
                </div>
                <Switch
                  id="functional"
                  checked={functional}
                  onCheckedChange={setFunctional}
                  aria-label="Cookies funcionais"
                />
              </div>

              <div className="flex items-start justify-between p-3 rounded-lg border">
                <div className="flex-1 mr-4">
                  <Label htmlFor="analytics" className="text-sm font-medium text-gray-900 cursor-pointer">
                    Cookies de Analytics
                  </Label>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Análise anônima de uso para melhorar a plataforma.
                    <span className="text-green-600 ml-1">Atualmente não utilizamos.</span>
                  </p>
                </div>
                <Switch
                  id="analytics"
                  checked={analytics}
                  onCheckedChange={setAnalytics}
                  aria-label="Cookies de analytics"
                />
              </div>

              <div className="flex items-start justify-between p-3 rounded-lg border">
                <div className="flex-1 mr-4">
                  <Label htmlFor="marketing" className="text-sm font-medium text-gray-900 cursor-pointer">
                    Cookies de Marketing
                  </Label>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Publicidade personalizada.
                    <span className="text-green-600 ml-1">Não utilizamos.</span>
                  </p>
                </div>
                <Switch
                  id="marketing"
                  checked={marketing}
                  onCheckedChange={setMarketing}
                  aria-label="Cookies de marketing"
                />
              </div>
            </div>

            {saveError && (
                <div className="mb-3 flex items-center justify-between gap-3" role="alert">
                  <p className="text-sm text-red-700">Não foi possível sincronizar suas preferências com a conta.</p>
                  <Button variant="outline" size="sm" disabled={saving} onClick={() => pendingPreferences && void save(pendingPreferences)}>Tentar novamente</Button>
                </div>
              )}
            {loadError && (
              <div className="mb-3 flex items-center justify-between gap-3" role="alert">
                <p className="text-sm text-red-700">Não foi possível carregar as preferências da conta.</p>
                <Button variant="outline" size="sm" disabled={loadingConsent} onClick={retryHydration}>
                  {loadingConsent ? 'Carregando…' : 'Tentar carregar novamente'}
                </Button>
              </div>
            )}
            <div className="flex flex-wrap gap-2 justify-end">
              <Button variant="outline" size="sm" disabled={saving} onClick={rejectAll} className="text-xs">
                Recusar não essenciais
              </Button>
              <Button
                size="sm"
                onClick={saveCustom}
                disabled={saving}
                className="text-xs bg-amber-500 hover:bg-amber-600 text-black border-0"
              >
                Salvar preferências
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export { loadConsentFromStorage, type CookiePreferences };
