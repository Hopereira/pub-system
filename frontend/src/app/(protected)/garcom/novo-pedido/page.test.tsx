import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import NovoPedidoPage from './page';
import { criarClienteRapido } from '@/services/clienteService';
import { criarPedidoGarcom } from '@/services/pedidoService';
import { getAmbientes } from '@/services/ambienteService';
import { getPontosEntregaAtivosPublic } from '@/services/pontoEntregaService';

const mockRouterPush = jest.fn();
const mockCliente = {
  id: 'cliente-1',
  nome: 'Cliente Teste',
  cpf: '52998224725',
  telefone: '11999999999',
  email: '',
  criadoEm: '',
  atualizadoEm: '',
};

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'garcom-1', cargo: 'GARCOM', role: 'GARCOM' },
  }),
}));

jest.mock('../GarcomRouteGuard', () => ({
  GarcomRouteGuard: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockRouterPush }),
  useSearchParams: () => new URLSearchParams(),
}));

jest.mock('@/services/clienteService', () => ({
  buscarClientes: jest.fn(),
  criarClienteRapido: jest.fn(),
}));

jest.mock('@/services/pedidoService', () => ({
  criarPedidoGarcom: jest.fn(),
}));

jest.mock('@/services/produtoService', () => ({
  getProdutos: jest.fn().mockResolvedValue([
    { id: 'produto-1', nome: 'Cerveja', categoria: 'Bebidas', preco: 10, descricao: '' },
  ]),
}));

jest.mock('@/services/mesaService', () => ({
  getMesas: jest.fn().mockResolvedValue([
    { id: 'mesa-1', numero: 7, status: 'LIVRE', ambiente: { nome: 'Salão' } },
  ]),
}));

jest.mock('@/services/ambienteService', () => ({
  getAmbientes: jest.fn(),
}));

jest.mock('@/services/pontoEntregaService', () => ({
  getPontosEntregaAtivosPublic: jest.fn(),
}));

jest.mock('sonner', () => ({
  toast: {
    error: jest.fn(),
    success: jest.fn(),
  },
}));

jest.mock('@/lib/logger', () => ({
  logger: {
    error: jest.fn(),
  },
}));

describe('NovoPedidoPage cliente rápido', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (criarClienteRapido as jest.Mock).mockResolvedValue(mockCliente);
    (criarPedidoGarcom as jest.Mock).mockResolvedValue({ id: 'pedido-1' });
  });

  it('cria o cliente sem localização operacional e mantém a mesa no pedido', async () => {
    render(<NovoPedidoPage />);

    fireEvent.click(await screen.findByRole('button', { name: /Criar Cliente Rápido/i }));

    expect(screen.queryByRole('option', { name: 'Ambiente (opcional)' })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Ponto de Entrega (opcional)' })).not.toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('Nome do cliente *'), {
      target: { value: 'Cliente Teste' },
    });
    fireEvent.change(screen.getByPlaceholderText('CPF *'), {
      target: { value: '52998224725' },
    });
    fireEvent.change(screen.getByPlaceholderText('Telefone (opcional, com DDD)'), {
      target: { value: '11999999999' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Criar$/ }));

    await waitFor(() => {
      expect(criarClienteRapido).toHaveBeenCalledWith({
        nome: 'Cliente Teste',
        cpf: '52998224725',
        telefone: '11999999999',
      });
    });
    expect(getAmbientes).not.toHaveBeenCalled();
    expect(getPontosEntregaAtivosPublic).not.toHaveBeenCalled();
    expect(screen.getByText('Cliente Teste')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'mesa-1' } });
    fireEvent.click(await screen.findByText('Cerveja'));
    fireEvent.click(screen.getByRole('button', { name: 'Enviar para Preparo' }));

    await waitFor(() => {
      expect(criarPedidoGarcom).toHaveBeenCalledWith(expect.objectContaining({
        clienteId: 'cliente-1',
        mesaId: 'mesa-1',
      }));
    });
  });
});
