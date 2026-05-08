import type { Metadata } from 'next';
import CentralPrivacidadeClient from './CentralPrivacidadeClient';

export const metadata: Metadata = {
  title: 'Central de Privacidade | Pub System',
  description:
    'Exercite seus direitos de titular de dados conforme a LGPD (Lei 13.709/2018). Solicite acesso, correção, exclusão ou portabilidade dos seus dados.',
};

export default function CentralDePrivacidadePage() {
  return <CentralPrivacidadeClient />;
}
