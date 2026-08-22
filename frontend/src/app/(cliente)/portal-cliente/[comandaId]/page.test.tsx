import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import PortalClientePage from './page';
import { bootstrapPublicComandaCapabilityFromHash } from '@/lib/public-comanda-capability-bootstrap';

jest.mock('next/navigation', () => ({
  useParams: () => ({ comandaId: 'comanda-portal' }),
}));

jest.mock('@/lib/public-comanda-capability-bootstrap', () => ({
  bootstrapPublicComandaCapabilityFromHash: jest.fn(),
}));

jest.mock('./PortalClienteClientPage', () => {
  function MockPortalClienteClientPage({ comandaId }: { comandaId: string }) {
    return <div data-testid="portal-client">portal:{comandaId}</div>;
  }
  return MockPortalClienteClientPage;
});

const source = fs.readFileSync(
  path.join(process.cwd(), 'src/app/(cliente)/portal-cliente/[comandaId]/page.tsx'),
  'utf8',
);

describe('portal SSR capability boundary', () => {
  it('does not execute a public comanda GET in the server entry', () => {
    expect(source).not.toContain('getPublicComandaById');
    expect(source).toContain('PublicComandaBootstrapBoundary');
    expect(source).toContain('<PortalClienteClientPage comandaId={comandaId} />');
  });

  it('does not mount the client consumer before bootstrap resolves', async () => {
    let resolveBootstrap: (() => void) | undefined;
    (bootstrapPublicComandaCapabilityFromHash as jest.Mock).mockImplementation(
      () => new Promise<void>((resolve) => { resolveBootstrap = resolve; }),
    );

    render(<PortalClientePage />);
    expect(screen.queryByTestId('portal-client')).not.toBeInTheDocument();
    await waitFor(() => expect(resolveBootstrap).toBeDefined());
    resolveBootstrap?.();
    await waitFor(() => expect(screen.getByTestId('portal-client')).toHaveTextContent('portal:comanda-portal'));
  });
});
