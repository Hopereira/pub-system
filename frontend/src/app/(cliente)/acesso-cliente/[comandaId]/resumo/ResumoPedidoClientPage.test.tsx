import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ResumoPedidoClientPage from './ResumoPedidoClientPage';

const mockRouter = { back: jest.fn(), push: jest.fn() };

jest.mock('next/navigation', () => ({
  useParams: jest.fn(() => ({ comandaId: 'comanda-123' })),
  useRouter: jest.fn(() => mockRouter),
}));

jest.mock('@/services/pedidoService', () => ({
  createPedidoFromCliente: jest.fn(),
}));

jest.mock('sonner', () => ({
  toast: {
    success: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock('@/components/ui/button', () => ({
  Button: ({ children, ...props }: any) => <button {...props}>{children}</button>,
}));

jest.mock('@/components/ui/card', () => {
  const Container = ({ children, ...props }: any) => <div {...props}>{children}</div>;

  return {
    Card: Container,
    CardContent: Container,
    CardDescription: Container,
    CardFooter: Container,
    CardHeader: Container,
    CardTitle: Container,
  };
});

jest.mock('@/components/ui/table', () => {
  const Container = ({ children, ...props }: any) => <div {...props}>{children}</div>;

  return {
    Table: Container,
    TableBody: Container,
    TableCell: Container,
    TableHead: Container,
    TableHeader: Container,
    TableRow: Container,
  };
});

jest.mock('lucide-react', () => ({
  ArrowLeft: () => null,
  ChefHat: () => null,
}));

describe('ResumoPedidoClientPage', () => {
  const mockCreatePedidoFromCliente = jest.requireMock('@/services/pedidoService')
    .createPedidoFromCliente as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    sessionStorage.clear();
    sessionStorage.setItem(
      'carrinho',
      JSON.stringify([
        {
          produtoId: 'produto-1',
          nome: 'Produto teste',
          preco: 10,
          quantidade: 2,
        },
      ]),
    );
    mockCreatePedidoFromCliente.mockResolvedValue({ id: 'pedido-123' });
  });

  it('usa params.comandaId ao criar o pedido público', async () => {
    render(<ResumoPedidoClientPage />);

    const sendButton = await screen.findByRole('button', { name: /Enviar para o Preparo/i });
    fireEvent.click(sendButton);

    await waitFor(() => {
      expect(mockCreatePedidoFromCliente).toHaveBeenCalledWith({
        comandaId: 'comanda-123',
        itens: [
          {
            produtoId: 'produto-1',
            quantidade: 2,
            observacao: undefined,
          },
        ],
      });
    });

    expect(mockCreatePedidoFromCliente).not.toHaveBeenCalledWith(
      expect.objectContaining({ comandaId: undefined }),
    );
  });
});
