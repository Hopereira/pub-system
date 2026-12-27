'use client';

import { FormEvent, ReactNode, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import api from '@/services/api';

interface CurrentLegalVersions {
  forceReaccept: boolean;
  requiredTermsVersion: string;
  requiredPrivacyVersion: string;
}

interface AcceptanceRecord {
  version: string;
  acceptedAt: string;
}

type AcceptanceMap = Record<string, AcceptanceRecord>;

export function LegalReacceptGate({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [required, setRequired] = useState<CurrentLegalVersions | null>(null);
  const [acceptances, setAcceptances] = useState<AcceptanceMap>({});
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data: current } = await api.get<CurrentLegalVersions>('/legal/current-versions');
      setRequired(current);
      if (!current.forceReaccept) {
        setAcceptances({});
        return;
      }
      const { data: mine } = await api.get<AcceptanceMap>('/legal/acceptances/me');
      setAcceptances(mine ?? {});
    } catch {
      setError('Não foi possível conferir os aceites legais. Tente novamente.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const current = required;
  const needsAcceptance = Boolean(
    current?.forceReaccept
    && (
      acceptances.TERMS_OF_USE?.version !== current.requiredTermsVersion
      || acceptances.PRIVACY_POLICY?.version !== current.requiredPrivacyVersion
    ),
  );

  async function submitAcceptance(event: FormEvent) {
    event.preventDefault();
    if (!termsAccepted || !privacyAccepted) return;

    setSubmitting(true);
    setError('');
    try {
      await api.post('/legal/acceptances', {
        acceptedTerms: termsAccepted,
        acceptedPrivacy: privacyAccepted,
      });
      await loadStatus();
    } catch {
      setError('Não foi possível registrar o aceite. Seus dados não foram alterados; tente novamente.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return null;
  if (!needsAcceptance && !error) return <>{children}</>;

  return (
    <div className="fixed inset-0 z-[100] overflow-y-auto bg-slate-950/70 p-4" role="presentation">
      <section
        aria-labelledby="legal-reaccept-title"
        aria-modal="true"
        className="mx-auto mt-[8vh] max-w-xl rounded-xl bg-white p-6 shadow-2xl"
        role="dialog"
      >
        <h1 id="legal-reaccept-title" className="text-xl font-semibold text-slate-900">
          Atualização dos documentos legais
        </h1>
        {error ? (
          <div className="mt-4 space-y-4" role="alert">
            <p className="text-sm text-red-700">{error}</p>
            <button type="button" onClick={() => void loadStatus()} className="rounded bg-slate-900 px-4 py-2 text-sm text-white">
              Tentar novamente
            </button>
          </div>
        ) : (
          <form className="mt-4 space-y-4" onSubmit={submitAcceptance}>
            <p className="text-sm text-slate-700">
              Para continuar, leia e confirme os documentos atuais: Termos v{current?.requiredTermsVersion} e Privacidade v{current?.requiredPrivacyVersion}.
            </p>
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={termsAccepted} onChange={(event) => setTermsAccepted(event.target.checked)} required />
              <span>Li e aceito os <Link className="text-blue-700 underline" href="/termos-de-uso" target="_blank">Termos de Uso</Link>.</span>
            </label>
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={privacyAccepted} onChange={(event) => setPrivacyAccepted(event.target.checked)} required />
              <span>Li e aceito a <Link className="text-blue-700 underline" href="/politica-de-privacidade" target="_blank">Política de Privacidade</Link>.</span>
            </label>
            <button type="submit" disabled={!termsAccepted || !privacyAccepted || submitting} className="rounded bg-slate-900 px-4 py-2 text-sm text-white disabled:opacity-50">
              {submitting ? 'Registrando…' : 'Confirmar aceite'}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}

