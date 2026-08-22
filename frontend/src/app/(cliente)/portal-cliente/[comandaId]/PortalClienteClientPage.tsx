'use client';

import { useEffect, useState } from 'react';
import { getPublicComandaById } from '@/services/comandaService';
import { getPublicPaginaEventoAtiva } from '@/services/paginaEventoService';
import ClienteHubPage from './ClienteHubPage';
import { Comanda } from '@/types/comanda';
import { PaginaEvento } from '@/types/pagina-evento';

export default function PortalClienteClientPage({ comandaId }: { comandaId: string }) {
  const [comanda, setComanda] = useState<Comanda | null>(null);
  const [paginaAtiva, setPaginaAtiva] = useState<PaginaEvento | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const [publicComanda, publicPagina] = await Promise.all([
          getPublicComandaById(comandaId),
          getPublicPaginaEventoAtiva(),
        ]);
        if (!active) return;
        setComanda(publicComanda);
        setPaginaAtiva(publicPagina ?? null);
        setHasError(!publicComanda);
      } catch {
        if (active) setHasError(true);
      } finally {
        if (active) setIsLoading(false);
      }
    };

    load();
    return () => { active = false; };
  }, [comandaId]);

  if (isLoading) {
    return <div className="flex items-center justify-center h-screen bg-gray-100">Carregando comanda...</div>;
  }

  if (hasError || !comanda) {
    return (
      <div className="flex items-center justify-center h-screen bg-gray-100">
        <div className="text-center p-8 bg-white rounded-lg shadow-md">
          <h1 className="text-2xl font-bold text-red-600">Erro</h1>
          <p className="text-gray-700 mt-2">Comanda não encontrada ou inválida.</p>
        </div>
      </div>
    );
  }

  return <ClienteHubPage comanda={comanda} paginaAtiva={paginaAtiva} />;
}
