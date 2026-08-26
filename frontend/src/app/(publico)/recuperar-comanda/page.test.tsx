import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import RecuperarComandaPage from './page';
import { recuperarComandaPublica } from '@/services/comandaService';

const mockPush = jest.fn();
let mockSearchParams = new URLSearchParams('tenant=tenant-a');

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
  useSearchParams: () => mockSearchParams,
}));

jest.mock('sonner', () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

jest.mock('@/services/comandaService', () => ({
  recuperarComandaPublica: jest.fn(),
}));

describe('RecuperarComandaPage', () => {
  const mockedToast = jest.requireMock('sonner').toast as {
    success: jest.Mock;
    error: jest.Mock;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockSearchParams = new URLSearchParams('tenant=tenant-a');
  });

  it('normaliza CPF, usa o service tenant-aware e redireciona após sucesso', async () => {
    (recuperarComandaPublica as jest.Mock).mockResolvedValue({
      id: 'comanda-cpf',
      status: 'ABERTA',
      cliente: { nome: 'Cliente' },
    });

    render(<RecuperarComandaPage />);
    fireEvent.click(screen.getByRole('button', { name: /cpf/i }));
    fireEvent.change(screen.getByLabelText('CPF'), { target: { value: '123.456.789-01' } });
    fireEvent.click(screen.getByRole('button', { name: /buscar comanda/i }));

    await waitFor(() => expect(recuperarComandaPublica).toHaveBeenCalledWith('12345678901', 'tenant-a'));
    expect(mockPush).not.toHaveBeenCalled();

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/portal-cliente/comanda-cpf'), {
      timeout: 1000,
    });
  });

  it('preserva a busca por código/UUID e o redirect', async () => {
    (recuperarComandaPublica as jest.Mock).mockResolvedValue({
      id: 'comanda-uuid',
      status: 'ABERTA',
    });

    render(<RecuperarComandaPage />);
    fireEvent.change(screen.getByLabelText('ID da Comanda'), {
      target: { value: 'A1B2C3D4-E5F6-7890-ABCD-EF1234567890' },
    });
    fireEvent.click(screen.getByRole('button', { name: /buscar comanda/i }));

    await waitFor(() => expect(recuperarComandaPublica).toHaveBeenCalledWith('a1b2c3d4-e5f6-7890-abcd-ef1234567890'));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/portal-cliente/comanda-uuid'), {
      timeout: 1000,
    });
  });

  it('mantém CPF sem tenant explícito para o backend recusar fail-closed', async () => {
    mockSearchParams = new URLSearchParams();
    (recuperarComandaPublica as jest.Mock).mockResolvedValue({
      id: 'comanda-cpf',
      status: 'ABERTA',
    });

    render(<RecuperarComandaPage />);
    fireEvent.click(screen.getByRole('button', { name: /cpf/i }));
    fireEvent.change(screen.getByLabelText('CPF'), { target: { value: '12345678901' } });
    fireEvent.click(screen.getByRole('button', { name: /buscar comanda/i }));

    await waitFor(() => expect(recuperarComandaPublica).toHaveBeenCalledWith('12345678901', undefined));
  });

  it('mostra mensagem segura quando o backend recusa a resolução do tenant', async () => {
    (recuperarComandaPublica as jest.Mock).mockRejectedValue({
      response: {
        status: 400,
        data: { message: 'Estabelecimento não identificado' },
      },
    });

    render(<RecuperarComandaPage />);
    fireEvent.change(screen.getByLabelText('ID da Comanda'), { target: { value: 'comanda-uuid' } });
    fireEvent.click(screen.getByRole('button', { name: /buscar comanda/i }));

    await waitFor(() => expect(mockedToast.error).toHaveBeenCalledWith(
      'Não foi possível identificar o estabelecimento. Acesse a recuperação pelo link ou QR Code do estabelecimento.',
    ));
    expect(mockedToast.error).not.toHaveBeenCalledWith(expect.stringContaining('tenant'));
  });

  it('mantém feedback para erro comum', async () => {
    (recuperarComandaPublica as jest.Mock).mockRejectedValue(new Error('Comanda não encontrada'));

    render(<RecuperarComandaPage />);
    fireEvent.change(screen.getByLabelText('ID da Comanda'), { target: { value: 'invalid' } });
    fireEvent.click(screen.getByRole('button', { name: /buscar comanda/i }));

    await waitFor(() => expect(mockedToast.error).toHaveBeenCalled());
  });
});
