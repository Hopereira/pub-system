import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import CardapioPage from './page';
import { bootstrapPublicComandaCapabilityFromHash } from '@/lib/public-comanda-capability-bootstrap';

jest.mock('next/navigation', () => ({
  useParams: () => ({ comandaId: 'comanda-cardapio' }),
}));

jest.mock('@/lib/public-comanda-capability-bootstrap', () => ({
  bootstrapPublicComandaCapabilityFromHash: jest.fn(),
}));

jest.mock('@/components/guards/ComandaGuard', () => ({
  ComandaGuard: function MockComandaGuard({ children }: { children: React.ReactNode }) {
    return <div data-testid="comanda-guard">{children}</div>;
  },
}));

jest.mock('./CardapioClientPage', () => {
  function MockCardapioClientPage({ comandaId }: { comandaId: string }) {
    return <div data-testid="cardapio-client">cardapio:{comandaId}</div>;
  }
  return MockCardapioClientPage;
});

const source = fs.readFileSync(
  path.join(process.cwd(), 'src/app/(cliente)/cardapio/[comandaId]/page.tsx'),
  'utf8',
);

describe('cardapio SSR capability boundary', () => {
  it('orders bootstrap outside the status guard and removes the server GET', () => {
    expect(source).not.toContain('getPublicComandaById');
    expect(source.indexOf('<PublicComandaBootstrapBoundary')).toBeLessThan(source.indexOf('<ComandaGuard'));
    expect(source).toContain('<CardapioClientPage comandaId={comandaId} />');
  });

  it('mounts guard and client only after bootstrap resolves', async () => {
    let resolveBootstrap: (() => void) | undefined;
    (bootstrapPublicComandaCapabilityFromHash as jest.Mock).mockImplementation(
      () => new Promise<void>((resolve) => { resolveBootstrap = resolve; }),
    );

    render(<CardapioPage />);
    expect(screen.queryByTestId('comanda-guard')).not.toBeInTheDocument();
    expect(screen.queryByTestId('cardapio-client')).not.toBeInTheDocument();
    await waitFor(() => expect(resolveBootstrap).toBeDefined());
    resolveBootstrap?.();
    await waitFor(() => expect(screen.getByTestId('cardapio-client')).toHaveTextContent('cardapio:comanda-cardapio'));
  });
});
