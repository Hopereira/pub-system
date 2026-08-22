'use client';

import { useParams } from 'next/navigation';
import PublicComandaBootstrapBoundary from '@/components/public-comanda/PublicComandaBootstrapBoundary';
import PortalClienteClientPage from './PortalClienteClientPage';

export default function PortalClientePage() {
  const params = useParams<{ comandaId: string }>();
  const comandaId = Array.isArray(params.comandaId) ? params.comandaId[0] : params.comandaId;

  if (!comandaId) {
    return <div className="flex items-center justify-center h-screen bg-gray-100">Comanda não informada.</div>;
  }

  return (
    <PublicComandaBootstrapBoundary comandaId={comandaId}>
      <PortalClienteClientPage comandaId={comandaId} />
    </PublicComandaBootstrapBoundary>
  );
}
