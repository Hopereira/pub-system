'use client';

import { useParams } from 'next/navigation';
import { ComandaGuard } from '@/components/guards/ComandaGuard';
import { ComandaStatus } from '@/types/comanda';
import PublicComandaBootstrapBoundary from '@/components/public-comanda/PublicComandaBootstrapBoundary';
import CardapioClientPage from './CardapioClientPage';

export default function CardapioPage() {
  const params = useParams<{ comandaId: string }>();
  const comandaId = Array.isArray(params.comandaId) ? params.comandaId[0] : params.comandaId;

  if (!comandaId) {
    return <div className="p-8 text-center text-red-500">ID da comanda não fornecido.</div>;
  }

  return (
    <PublicComandaBootstrapBoundary comandaId={comandaId}>
      <ComandaGuard
        comandaId={comandaId}
        allowedStatuses={[ComandaStatus.ABERTA]}
        redirectOnInvalid={false}
      >
        <CardapioClientPage comandaId={comandaId} />
      </ComandaGuard>
    </PublicComandaBootstrapBoundary>
  );
}
