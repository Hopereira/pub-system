'use client';

import { useParams } from 'next/navigation';
import PublicComandaBootstrapBoundary from '@/components/public-comanda/PublicComandaBootstrapBoundary';
import ResumoPedidoClientPage from "./ResumoPedidoClientPage";

// Este é um Server Component simples que renderiza nosso componente de cliente.
// Isso segue as melhores práticas do Next.js App Router.
export default function ResumoPedidoPage() {
    const params = useParams<{ comandaId: string }>();
    const comandaId = Array.isArray(params.comandaId) ? params.comandaId[0] : params.comandaId;

    if (!comandaId) {
        return <div className="flex justify-center items-center h-screen">ID da comanda não fornecido.</div>;
    }

    return (
        <PublicComandaBootstrapBoundary comandaId={comandaId}>
            <ResumoPedidoClientPage />
        </PublicComandaBootstrapBoundary>
    );
}
