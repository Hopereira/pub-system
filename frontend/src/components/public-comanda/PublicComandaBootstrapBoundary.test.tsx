import { render, screen, waitFor } from '@testing-library/react';
import PublicComandaBootstrapBoundary from './PublicComandaBootstrapBoundary';
import { bootstrapPublicComandaCapabilityFromHash } from '@/lib/public-comanda-capability-bootstrap';

jest.mock('@/lib/public-comanda-capability-bootstrap', () => ({
  bootstrapPublicComandaCapabilityFromHash: jest.fn(),
}));

describe('PublicComandaBootstrapBoundary', () => {
  it('mounts consumers only after bootstrap', async () => {
    let resolveBootstrap: (() => void) | undefined;
    (bootstrapPublicComandaCapabilityFromHash as jest.Mock).mockImplementation(
      () => new Promise<void>((resolve) => { resolveBootstrap = resolve; }),
    );

    render(
      <PublicComandaBootstrapBoundary comandaId="comanda-a">
        <div data-testid="consumer">consumer</div>
      </PublicComandaBootstrapBoundary>,
    );

    expect(screen.queryByTestId('consumer')).not.toBeInTheDocument();
    await waitFor(() => expect(resolveBootstrap).toBeDefined());
    resolveBootstrap?.();
    await waitFor(() => expect(screen.getByTestId('consumer')).toBeInTheDocument());
  });

  it('reboots on comanda change before mounting the new consumer', async () => {
    const pending: Record<string, { resolve: () => void }> = {};
    (bootstrapPublicComandaCapabilityFromHash as jest.Mock).mockImplementation((comandaId: string) => (
      new Promise<void>((resolve) => { pending[comandaId] = { resolve }; })
    ));

    const { rerender } = render(
      <PublicComandaBootstrapBoundary comandaId="comanda-a">
        <div data-testid="consumer">consumer</div>
      </PublicComandaBootstrapBoundary>,
    );
    await waitFor(() => expect(pending['comanda-a']).toBeDefined());
    pending['comanda-a'].resolve();
    await waitFor(() => expect(screen.getByTestId('consumer')).toBeInTheDocument());

    rerender(
      <PublicComandaBootstrapBoundary comandaId="comanda-b">
        <div data-testid="consumer">consumer-b</div>
      </PublicComandaBootstrapBoundary>,
    );
    expect(screen.queryByTestId('consumer')).not.toBeInTheDocument();
    await waitFor(() => expect(pending['comanda-b']).toBeDefined());
    pending['comanda-b'].resolve();
    await waitFor(() => expect(screen.getByTestId('consumer')).toHaveTextContent('consumer-b'));
    expect(bootstrapPublicComandaCapabilityFromHash).toHaveBeenCalledWith('comanda-a');
    expect(bootstrapPublicComandaCapabilityFromHash).toHaveBeenCalledWith('comanda-b');
  });
});
