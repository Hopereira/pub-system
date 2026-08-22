import { render, screen, waitFor } from '@testing-library/react';
import CardapioClientPage from './CardapioClientPage';
import { getPublicComandaById } from '@/services/comandaService';
import { getProdutosPublic } from '@/services/produtoService';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn() }),
}));

jest.mock('@/services/comandaService', () => ({
  getPublicComandaById: jest.fn(),
}));

jest.mock('@/services/produtoService', () => ({
  getProdutosPublic: jest.fn(),
}));

jest.mock('@/services/pedidoService', () => ({
  createPedidoFromCliente: jest.fn(),
}));

jest.mock('@/components/cardapio/ProdutoCard', () => {
  function MockProdutoCard({ produto }: { produto: { nome: string } }) {
    return <div data-testid="produto-card">{produto.nome}</div>;
  }
  return MockProdutoCard;
});
jest.mock('@/components/pedidos/PedidoReviewSheet', () => ({ PedidoReviewSheet: () => null }));
jest.mock('@/components/cardapio/AddProdutoDialog', () => ({ AddProdutoDialog: () => null }));
jest.mock('@/components/cardapio/EditItemDialog', () => ({ EditItemDialog: () => null }));
jest.mock('sonner', () => ({ toast: { error: jest.fn(), success: jest.fn(), info: jest.fn() } }));

describe('CardapioClientPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getProdutosPublic as jest.Mock).mockResolvedValue([]);
  });

  it('busca a comanda no client-side e só renderiza a UI principal após resolução', async () => {
    let resolveComanda: ((value: unknown) => void) | undefined;
    (getPublicComandaById as jest.Mock).mockImplementation(() => new Promise((resolve) => {
      resolveComanda = resolve;
    }));

    render(<CardapioClientPage comandaId="comanda-cardapio" />);
    expect(screen.getByText('Carregando comanda...')).toBeInTheDocument();
    expect(getPublicComandaById).toHaveBeenCalledWith('comanda-cardapio');
    expect(screen.queryByText('Cardápio')).not.toBeInTheDocument();

    resolveComanda?.({ id: 'comanda-cardapio', mesa: { numero: 7 }, cliente: { nome: 'Cliente' } });
    await waitFor(() => expect(screen.getByText('Cardápio')).toBeInTheDocument());
  });

  it('mantém fallback quando a leitura client-side retorna null ou falha', async () => {
    (getPublicComandaById as jest.Mock).mockResolvedValue(null);
    const { unmount } = render(<CardapioClientPage comandaId="comanda-cardapio" />);
    await waitFor(() => expect(screen.getByText('Comanda não encontrada ou inválida.')).toBeInTheDocument());
    unmount();

    (getPublicComandaById as jest.Mock).mockRejectedValue(new Error('network'));
    render(<CardapioClientPage comandaId="comanda-cardapio" />);
    await waitFor(() => expect(screen.getByText('Comanda não encontrada ou inválida.')).toBeInTheDocument());
  });
});
