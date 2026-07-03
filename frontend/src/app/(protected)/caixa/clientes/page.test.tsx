import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import CaixaClientesPage from './page';
import { getComandasAbertas } from '@/services/comandaService';
import { ComandaStatus } from '@/types/comanda';

jest.mock('@/services/comandaService', () => ({
  getComandasAbertas: jest.fn(),
}));

const comandasAbertas = [
  {
    id: 'comanda-1',
    codigo: 'CMD-001',
    status: ComandaStatus.ABERTA,
    pedidos: [],
    total: 123.45,
    cliente: {
      id: 'cliente-1',
      nome: 'Maria Souza',
      cpf: '12345678901',
      telefone: '(11) 99999-1111',
      email: 'maria@example.com',
    },
    mesa: {
      id: 'mesa-12',
      numero: 12,
      status: 'OCUPADA',
      ambiente: { id: 'ambiente-1', nome: 'Salao' },
    },
  },
  {
    id: 'comanda-2',
    codigo: 'CMD-002',
    status: ComandaStatus.ABERTA,
    pedidos: [],
    cliente: {
      id: 'cliente-2',
      nome: 'Joao Pereira',
      cpf: '987.654.321-00',
      telefone: '(11) 98888-2222',
    },
    mesa: {
      id: 'mesa-7',
      numero: 7,
      status: 'OCUPADA',
      ambiente: { id: 'ambiente-1', nome: 'Salao' },
    },
  },
];

describe('CaixaClientesPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.mocked(getComandasAbertas).mockResolvedValue(comandasAbertas as any);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renderiza clientes vindos de comandas ativas', async () => {
    render(<CaixaClientesPage />);

    expect(screen.getByText('Carregando clientes...')).toBeInTheDocument();

    expect(await screen.findByText('Maria Souza')).toBeInTheDocument();
    expect(screen.getByText('Joao Pereira')).toBeInTheDocument();
    expect(screen.getByText('Comanda #CMD-001 - Mesa 12')).toBeInTheDocument();
    expect(screen.getByText('R$ 123,45')).toBeInTheDocument();
    expect(getComandasAbertas).toHaveBeenCalledTimes(1);
  });

  it('busca por nome encontra resultado', async () => {
    render(<CaixaClientesPage />);

    await screen.findByText('Maria Souza');
    fireEvent.change(screen.getByPlaceholderText('Buscar por nome, CPF, mesa ou comanda...'), {
      target: { value: 'joao' },
    });

    expect(screen.getByText('Joao Pereira')).toBeInTheDocument();
    expect(screen.queryByText('Maria Souza')).not.toBeInTheDocument();
  });

  it('busca por CPF sem mascara encontra resultado', async () => {
    render(<CaixaClientesPage />);

    await screen.findByText('Maria Souza');
    fireEvent.change(screen.getByPlaceholderText('Buscar por nome, CPF, mesa ou comanda...'), {
      target: { value: '12345678901' },
    });

    expect(screen.getByText('Maria Souza')).toBeInTheDocument();
    expect(screen.queryByText('Joao Pereira')).not.toBeInTheDocument();
  });

  it('busca por CPF com mascara encontra resultado', async () => {
    render(<CaixaClientesPage />);

    await screen.findByText('Maria Souza');
    fireEvent.change(screen.getByPlaceholderText('Buscar por nome, CPF, mesa ou comanda...'), {
      target: { value: '987.654.321-00' },
    });

    expect(screen.getByText('Joao Pereira')).toBeInTheDocument();
    expect(screen.queryByText('Maria Souza')).not.toBeInTheDocument();
  });

  it('busca por mesa encontra resultado', async () => {
    render(<CaixaClientesPage />);

    await screen.findByText('Maria Souza');
    fireEvent.change(screen.getByPlaceholderText('Buscar por nome, CPF, mesa ou comanda...'), {
      target: { value: '12' },
    });

    expect(screen.getByText('Maria Souza')).toBeInTheDocument();
    expect(screen.queryByText('Joao Pereira')).not.toBeInTheDocument();
  });

  it('busca sem resultado mostra empty state real', async () => {
    render(<CaixaClientesPage />);

    await screen.findByText('Maria Souza');
    fireEvent.change(screen.getByPlaceholderText('Buscar por nome, CPF, mesa ou comanda...'), {
      target: { value: 'cliente inexistente' },
    });

    expect(screen.getByText('Nenhum cliente encontrado')).toBeInTheDocument();
    expect(screen.getByText('Tente buscar com outros termos')).toBeInTheDocument();
  });

  it('erro da API mostra mensagem amigavel', async () => {
    jest.mocked(getComandasAbertas).mockRejectedValueOnce(new Error('Falha'));

    render(<CaixaClientesPage />);

    expect(await screen.findByText('Erro ao carregar clientes')).toBeInTheDocument();
    expect(screen.getByText('Não foi possível carregar clientes com comandas ativas.')).toBeInTheDocument();
  });

  it('retorno nao-array nao quebra a tela', async () => {
    jest.mocked(getComandasAbertas).mockResolvedValueOnce({ data: [] } as any);

    render(<CaixaClientesPage />);

    await waitFor(() => {
      expect(getComandasAbertas).toHaveBeenCalledTimes(1);
    });

    expect(screen.getByText('Nenhum cliente encontrado')).toBeInTheDocument();
    expect(screen.getByText('Não há clientes com comandas ativas no momento')).toBeInTheDocument();
  });
});
