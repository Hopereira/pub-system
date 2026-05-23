import type { Metadata } from 'next';
import StatusPageClient from './StatusPageClient';

export const metadata: Metadata = {
  title: 'Status do Pub System',
  description: 'Acompanhe a disponibilidade dos serviços do Pub System em tempo real.',
};

export default function StatusPage() {
  return <StatusPageClient />;
}
