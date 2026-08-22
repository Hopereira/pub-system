import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { act, render, waitFor } from '@testing-library/react';
import ComandaClientePage from './page';
import { bootstrapPublicComandaCapabilityFromHash } from '@/lib/public-comanda-capability-bootstrap';
import { getPublicComandaCapability } from '@/lib/public-comanda-capability';
import { useComandaSubscription } from '@/hooks/useComandaSubscription';

jest.mock('next/navigation', () => ({
  useParams: () => ({ comandaId: 'comanda-runtime' }),
}));

jest.mock('@/hooks/useComandaSubscription', () => ({
  useComandaSubscription: jest.fn(),
}));

jest.mock('@/lib/public-comanda-capability-bootstrap', () => ({
  bootstrapPublicComandaCapabilityFromHash: jest.fn(),
}));

jest.mock('@/lib/public-comanda-capability', () => ({
  getPublicComandaCapability: jest.fn(),
}));

jest.mock('@/components/pontos-entrega/MudarLocalModal', () => () => null);
jest.mock('@/components/avaliacao/ModalAvaliacao', () => () => null);

const source = fs.readFileSync(
  path.join(process.cwd(), 'src/app/(cliente)/acesso-cliente/[comandaId]/page.tsx'),
  'utf8',
);

describe('acesso-cliente bootstrap boundary', () => {
  beforeEach(() => {
    (getPublicComandaCapability as jest.Mock).mockReturnValue('token-a');
  });

  it('mounts the HTTP/WS consumer only inside the bootstrap boundary', () => {
    expect(source).toContain('PublicComandaBootstrapBoundary');
    expect(source.indexOf('PublicComandaBootstrapBoundary')).toBeLessThan(
      source.indexOf('ComandaClienteContent'),
    );
    expect(source).toContain('useComandaSubscription(');
    expect(source).toContain('storedPublicAccessToken');
  });

  it('não inicia useComandaSubscription antes do bootstrap e usa o ID correto depois', async () => {
    let resolveBootstrap: (() => void) | undefined;
    (bootstrapPublicComandaCapabilityFromHash as jest.Mock).mockImplementation(
      () => new Promise<void>((resolve) => { resolveBootstrap = resolve; }),
    );
    (useComandaSubscription as jest.Mock).mockReturnValue({
      comanda: null,
      isLoading: true,
      error: null,
      changedPedidos: new Set(),
      audioConsentNeeded: false,
      handleAllowAudio: jest.fn(),
    });

    await act(async () => { render(<ComandaClientePage />); });
    expect(useComandaSubscription).not.toHaveBeenCalled();
    resolveBootstrap?.();
    await waitFor(() => expect(useComandaSubscription).toHaveBeenCalledWith('comanda-runtime', 'token-a'));
    expect(getPublicComandaCapability).toHaveBeenCalledWith('comanda-runtime');
  });
});
