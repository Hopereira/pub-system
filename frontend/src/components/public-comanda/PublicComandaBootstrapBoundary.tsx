'use client';

import { useEffect, useState } from 'react';
import { bootstrapPublicComandaCapabilityFromHash } from '@/lib/public-comanda-capability-bootstrap';

interface PublicComandaBootstrapBoundaryProps {
  comandaId: string;
  children: React.ReactNode;
}

export default function PublicComandaBootstrapBoundary({
  comandaId,
  children,
}: PublicComandaBootstrapBoundaryProps) {
  const [bootstrappedFor, setBootstrappedFor] = useState<string | null>(null);

  useEffect(() => {
    setBootstrappedFor(null);
    Promise.resolve()
      .then(() => bootstrapPublicComandaCapabilityFromHash(comandaId))
      .catch(() => undefined)
      .finally(() => setBootstrappedFor(comandaId));
  }, [comandaId]);

  if (bootstrappedFor !== comandaId) {
    return <div className="flex min-h-screen items-center justify-center">Carregando...</div>;
  }

  return <>{children}</>;
}
