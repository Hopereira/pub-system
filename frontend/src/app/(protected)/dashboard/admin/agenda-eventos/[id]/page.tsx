// Caminho: frontend/src/app/(protected)/dashboard/admin/agenda-eventos/[id]/page.tsx
'use client';

import { use } from 'react';
import EventoFormPage from './EventoFormPage';
import { FeatureGate, Feature, invalidatePlanFeaturesCache } from '@/hooks/usePlanFeatures';

// Invalida o cache de features sincronamente antes do primeiro render,
// garantindo que o FeatureGate nunca use dados stale ao abrir esta página.
invalidatePlanFeaturesCache();

interface PageProps {
  params: Promise<{ id: string }>;
}

export default function GerirEventoPage({ params }: PageProps) {
  const { id } = use(params);

  return (
    <FeatureGate feature={Feature.EVENTOS}>
      <EventoFormPage eventoId={id} />
    </FeatureGate>
  );
}