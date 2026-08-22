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
});
