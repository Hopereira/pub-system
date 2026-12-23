'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import api from '@/services/api';
import { X, Settings, Cookie } from 'lucide-react';

const CONSENT_KEY = 'pub_cookie_consent_v1';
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
    const raw = localStorage.getItem(CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CookiePreferences;
    if (parsed.version !== CONSENT_VERSION) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveConsentToStorage(prefs: Omit<CookiePreferences, 'essential' | 'timestamp' | 'version'>) {
  if (typeof window === 'undefined') return;
  const consent: CookiePreferences = {
    version: CONSENT_VERSION,
    timestamp: new Date().toISOString(),
    essential: true,
    functional: prefs.functional,
    analytics: prefs.analytics,
    marketing: prefs.marketing,
  };
  localStorage.setItem(CONSENT_KEY, JSON.stringify(consent));
  window.dispatchEvent(new CustomEvent('cookieConsentUpdated', { detail: consent }));

  // Keep anonymous visitors entirely client-side. Authenticated API calls use
  // the existing same-origin proxy and session token interceptor.
  if (sessionStorage.getItem('access_token')) {
    void api.post('/legal/cookie-consent', {
      essential: consent.essential,
      functional: consent.functional,
      analytics: consent.analytics,
      marketing: consent.marketing,
      consentVersion: consent.version,
    }).catch(() => {
      // Local persistence remains available if the account sync is temporarily unavailable.
    });
  }
}

export function CookieBanner() {
  const [show, setShow] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [functional, setFunctional] = useState(true);
  const [analytics, setAnalytics] = useState(false);
  const [marketing, setMarketing] = useState(false);

  useEffect(() => {
    const consent = loadConsentFromStorage();
    if (!consent) {
      const timer = setTimeout(() => setShow(true), 800);
      return () => clearTimeout(timer);
    }
  }, []);

  const acceptAll = () => {
    saveConsentToStorage({ functional: true, analytics: true, marketing: true });
    setShow(false);
  };

  const rejectAll = () => {
    saveConsentToStorage({ functional: false, analytics: false, marketing: false });
    setShow(false);
  };

  const saveCustom = () => {
    saveConsentToStorage({ functional, analytics, marketing });
    setShow(false);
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
                className="text-xs"
              >
                Recusar não essenciais
              </Button>
              <Button
                size="sm"
                onClick={acceptAll}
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

            <div className="flex flex-wrap gap-2 justify-end">
              <Button variant="outline" size="sm" onClick={rejectAll} className="text-xs">
                Recusar não essenciais
              </Button>
              <Button
                size="sm"
                onClick={saveCustom}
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
