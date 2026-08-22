import { render, screen, waitFor } from '@testing-library/react';
import PortalClienteClientPage from './PortalClienteClientPage';
import { getPublicComandaById } from '@/services/comandaService';
import { getPublicPaginaEventoAtiva } from '@/services/paginaEventoService';

jest.mock('@/services/comandaService', () => ({
  getPublicComandaById: jest.fn(),
}));

jest.mock('@/services/paginaEventoService', () => ({
  getPublicPaginaEventoAtiva: jest.fn(),
}));

jest.mock('./ClienteHubPage', () => {
  function MockClienteHubPage({ comanda }: { comanda: { id: string } }) {
    return <div data-testid="cliente-hub">hub:{comanda.id}</div>;
  }
  return MockClienteHubPage;
});

describe('PortalClienteClientPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getPublicPaginaEventoAtiva as jest.Mock).mockResolvedValue(null);
  });

  it('busca a comanda no client-side após montar e só monta o hub com dados válidos', async () => {
    let resolveComanda: ((value: unknown) => void) | undefined;
    (getPublicComandaById as jest.Mock).mockImplementation(() => new Promise((resolve) => {
      resolveComanda = resolve;
    }));

    render(<PortalClienteClientPage comandaId="comanda-portal" />);
    expect(screen.getByText('Carregando comanda...')).toBeInTheDocument();
    expect(getPublicComandaById).toHaveBeenCalledWith('comanda-portal');
    expect(screen.queryByTestId('cliente-hub')).not.toBeInTheDocument();

    resolveComanda?.({ id: 'comanda-portal', cliente: { nome: 'Cliente' } });
    await waitFor(() => expect(screen.getByTestId('cliente-hub')).toHaveTextContent('hub:comanda-portal'));
  });

  it('mantém fallback de erro quando a leitura client-side falha', async () => {
    (getPublicComandaById as jest.Mock).mockRejectedValue(new Error('network'));

    render(<PortalClienteClientPage comandaId="comanda-portal" />);
    await waitFor(() => expect(screen.getByText('Comanda não encontrada ou inválida.')).toBeInTheDocument());
    expect(screen.queryByTestId('cliente-hub')).not.toBeInTheDocument();
  });
});
