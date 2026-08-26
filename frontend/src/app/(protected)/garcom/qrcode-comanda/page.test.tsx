import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import QRCodeComandaPage from './page';
import { getAllComandas, issuePublicComandaAccess } from '@/services/comandaService';
import { getSlug } from '@/services/tenantSettingsService';
import { toast } from 'sonner';

const mockSubscribe = jest.fn();
const mockUnsubscribe = jest.fn();
let mockUser: any = {
  id: 'garcom-1',
  cargo: 'GARCOM',
  role: 'GARCOM',
  nome: 'Garcom Teste',
};

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
  }),
}));

jest.mock('@/components/guards/RoleGuard', () => ({
  RoleGuard: ({ allowedRoles, children }: { allowedRoles: string[]; children: React.ReactNode }) => {
    const role = mockUser.cargo || mockUser.role;
    return role && allowedRoles.includes(role) ? <>{children}</> : null;
  },
}));

jest.mock('@/context/SocketContext', () => ({
  useSocket: () => ({
    subscribe: mockSubscribe,
    unsubscribe: mockUnsubscribe,
  }),
}));

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: jest.fn(),
  }),
}));

jest.mock('qrcode.react', () => ({
  QRCodeSVG: ({ value, id }: { value: string; id?: string }) => (
    <svg id={id} data-testid="qr-code" data-value={value} />
  ),
}));

jest.mock('@/services/comandaService', () => ({
  getAllComandas: jest.fn().mockResolvedValue([]),
  issuePublicComandaAccess: jest.fn(),
}));

jest.mock('@/services/tenantSettingsService', () => ({
  getSlug: jest.fn(),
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

describe('QRCodeComandaPage route guard', () => {
  beforeEach(() => {
    mockUser = {
      id: 'garcom-1',
      cargo: 'GARCOM',
      role: 'GARCOM',
      nome: 'Garcom Teste',
    };
    jest.clearAllMocks();
    (getAllComandas as jest.Mock).mockResolvedValue([]);
    (issuePublicComandaAccess as jest.Mock).mockReset();
    (getSlug as jest.Mock).mockResolvedValue({ slug: 'tenant-a', publicUrl: null });
  });

  it('GARCOM monta a tela e inicia services/subscriptions', async () => {
    render(<QRCodeComandaPage />);

    expect(await screen.findByText('Gerar QR Code')).toBeInTheDocument();
    await waitFor(() => expect(getAllComandas).toHaveBeenCalledTimes(1));
    expect(mockSubscribe).toHaveBeenCalledWith('comanda_atualizada', expect.any(Function));
    expect(mockSubscribe).toHaveBeenCalledWith('novo_pedido', expect.any(Function));
  });

  it('gera link de recuperação com o slug canônico do tenant', async () => {
    render(<QRCodeComandaPage />);

    expect(await screen.findByText('http://localhost/recuperar-comanda?tenant=tenant-a')).toBeInTheDocument();
    expect(getSlug).toHaveBeenCalledTimes(1);
  });

  it('codifica o slug no link e falha fechado quando o slug não está disponível', async () => {
    (getSlug as jest.Mock).mockResolvedValueOnce({ slug: 'tenant & a', publicUrl: null });
    const { unmount } = render(<QRCodeComandaPage />);

    expect(await screen.findByText('http://localhost/recuperar-comanda?tenant=tenant+%26+a')).toBeInTheDocument();
    unmount();

    (getSlug as jest.Mock).mockResolvedValueOnce({ slug: null, publicUrl: null });
    render(<QRCodeComandaPage />);

    expect(await screen.findByText(
      'Não foi possível identificar o estabelecimento para gerar o link de recuperação.',
    )).toBeInTheDocument();
    expect(screen.queryByText('http://localhost/recuperar-comanda')).not.toBeInTheDocument();
  });

  it('ADMIN permanece permitido conforme policy da rota', async () => {
    mockUser = { id: 'admin-1', cargo: 'ADMIN', role: 'ADMIN', nome: 'Admin Teste' };

    render(<QRCodeComandaPage />);

    expect(await screen.findByText('Gerar QR Code')).toBeInTheDocument();
    await waitFor(() => expect(getAllComandas).toHaveBeenCalledTimes(1));
  });

  it('GERENTE permanece negado conforme policy da rota', () => {
    mockUser = { id: 'ger-1', cargo: 'GERENTE', role: 'GERENTE', nome: 'Gerente Teste' };

    render(<QRCodeComandaPage />);

    expect(screen.queryByText('Gerar QR Code')).not.toBeInTheDocument();
    expect(getAllComandas).not.toHaveBeenCalled();
    expect(mockSubscribe).not.toHaveBeenCalled();
  });

  it('COZINHEIRO não monta conteúdo nem dispara services/subscriptions antes da autorização', () => {
    mockUser = {
      id: 'coz-1',
      cargo: 'COZINHEIRO',
      role: 'COZINHEIRO',
      nome: 'Cozinheiro Teste',
    };

    render(<QRCodeComandaPage />);

    expect(screen.queryByText('Gerar QR Code')).not.toBeInTheDocument();
    expect(screen.queryByTestId('qr-code')).not.toBeInTheDocument();
    expect(getAllComandas).not.toHaveBeenCalled();
    expect(mockSubscribe).not.toHaveBeenCalled();
  });

  it('emite QR seguro somente após ação explícita e mantém a URL coerente', async () => {
    (getAllComandas as jest.Mock).mockResolvedValue([{
      id: 'comanda-a',
      status: 'ABERTA',
      cliente: { nome: 'Cliente A' },
      mesa: { numero: 1 },
    }]);
    (issuePublicComandaAccess as jest.Mock).mockResolvedValue({
      comandaId: 'comanda-a',
      publicAccessToken: 'synthetic-token',
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    });

    render(<QRCodeComandaPage />);
    expect(issuePublicComandaAccess).not.toHaveBeenCalled();
    expect(await screen.findByTestId('qr-code')).toHaveAttribute(
      'data-value',
      'http://localhost/acesso-cliente/comanda-a',
    );

    await waitFor(() => expect(screen.getByRole('button', { name: /Gerar QR Seguro/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Gerar QR Seguro/i }));
    await waitFor(() => expect(issuePublicComandaAccess).toHaveBeenCalledWith('comanda-a'));
    expect(screen.getByTestId('qr-code')).toHaveAttribute(
      'data-value',
      'http://localhost/acesso-cliente/comanda-a#cap=synthetic-token',
    );
  });

  it('mostra loading e impede uma segunda emissão enquanto a primeira está pendente', async () => {
    let resolveIssuer: ((value: unknown) => void) | undefined;
    (getAllComandas as jest.Mock).mockResolvedValue([{
      id: 'comanda-a', status: 'ABERTA', cliente: { nome: 'Cliente A' }, mesa: { numero: 1 },
    }]);
    (issuePublicComandaAccess as jest.Mock).mockImplementation(() => new Promise((resolve) => {
      resolveIssuer = resolve;
    }));

    render(<QRCodeComandaPage />);
    const button = await screen.findByRole('button', { name: /Gerar QR Seguro/i });
    fireEvent.click(button);
    expect(await screen.findByRole('button', { name: 'Gerando QR seguro...' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Gerando QR seguro...' }));
    expect(issuePublicComandaAccess).toHaveBeenCalledTimes(1);

    resolveIssuer?.({
      comandaId: 'comanda-a',
      publicAccessToken: 'synthetic-secret-capability',
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    });
    await waitFor(() => expect(screen.getByRole('button', { name: /Reemitir QR Seguro/i })).toBeInTheDocument());
  });

  it.each([
    [403, 'Esta comanda não está disponível para gerar QR seguro.'],
    [404, 'Comanda não encontrada.'],
  ])('trata issuer %s sem vazar token', async (status, message) => {
    (getAllComandas as jest.Mock).mockResolvedValue([{
      id: 'comanda-a', status: 'ABERTA', cliente: { nome: 'Cliente A' }, mesa: { numero: 1 },
    }]);
    (issuePublicComandaAccess as jest.Mock).mockRejectedValue({
      response: { status },
      data: { publicAccessToken: 'synthetic-secret-capability' },
    });

    render(<QRCodeComandaPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Gerar QR Seguro/i }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message));
    expect(screen.queryByText('synthetic-secret-capability')).not.toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalledWith(expect.stringContaining('synthetic-secret-capability'));
  });

  it.each([
    { comandaId: 'other-comanda', publicAccessToken: 'synthetic-secret-capability', expiresAt: new Date(Date.now() + 3600_000).toISOString() },
    { comandaId: 'comanda-a', publicAccessToken: '', expiresAt: new Date(Date.now() + 3600_000).toISOString() },
    { comandaId: 'comanda-a', publicAccessToken: 'synthetic-secret-capability', expiresAt: 'invalid-date' },
  ])('não cria QR seguro para resposta inválida do issuer', async (response) => {
    (getAllComandas as jest.Mock).mockResolvedValue([{
      id: 'comanda-a', status: 'ABERTA', cliente: { nome: 'Cliente A' }, mesa: { numero: 1 },
    }]);
    (issuePublicComandaAccess as jest.Mock).mockResolvedValue(response);

    render(<QRCodeComandaPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Gerar QR Seguro/i }));
    await waitFor(() => expect(issuePublicComandaAccess).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('qr-code')).toHaveAttribute(
      'data-value',
      'http://localhost/acesso-cliente/comanda-a',
    );
    expect(screen.queryByText('synthetic-secret-capability')).not.toBeInTheDocument();
  });

  it('reissue substitui somente o QR da mesma comanda e isola A de B', async () => {
    (getAllComandas as jest.Mock).mockResolvedValue([
      { id: 'comanda-a', status: 'ABERTA', cliente: { nome: 'Cliente A' }, mesa: { numero: 1 } },
      { id: 'comanda-b', status: 'ABERTA', cliente: { nome: 'Cliente B' }, mesa: { numero: 2 } },
    ]);
    (issuePublicComandaAccess as jest.Mock)
      .mockResolvedValueOnce({ comandaId: 'comanda-a', publicAccessToken: 'token-a-1', expiresAt: new Date(Date.now() + 3600_000).toISOString() })
      .mockResolvedValueOnce({ comandaId: 'comanda-a', publicAccessToken: 'token-a-2', expiresAt: new Date(Date.now() + 3600_000).toISOString() });

    render(<QRCodeComandaPage />);
    await screen.findAllByTestId('qr-code');
    const buttons = await screen.findAllByRole('button', { name: /Gerar QR Seguro/i });
    fireEvent.click(buttons[0]);
    await waitFor(() => expect(screen.getAllByTestId('qr-code')[0]).toHaveAttribute('data-value', expect.stringContaining('#cap=token-a-1')));
    expect(screen.getAllByTestId('qr-code')[1]).toHaveAttribute('data-value', 'http://localhost/acesso-cliente/comanda-b');

    fireEvent.click(screen.getByRole('button', { name: /Reemitir QR Seguro/i }));
    await waitFor(() => expect(screen.getAllByTestId('qr-code')[0]).toHaveAttribute('data-value', expect.stringContaining('#cap=token-a-2')));
    expect(screen.getAllByTestId('qr-code')[1]).toHaveAttribute('data-value', 'http://localhost/acesso-cliente/comanda-b');
    expect(issuePublicComandaAccess).toHaveBeenNthCalledWith(1, 'comanda-a');
    expect(issuePublicComandaAccess).toHaveBeenNthCalledWith(2, 'comanda-a');
  });

  it('copia a URL legacy antes da emissão e a mesma URL segura depois', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    (getAllComandas as jest.Mock).mockResolvedValue([{
      id: 'comanda-a', status: 'ABERTA', cliente: { nome: 'Cliente A' }, mesa: { numero: 1 },
    }]);
    (issuePublicComandaAccess as jest.Mock).mockResolvedValue({
      comandaId: 'comanda-a', publicAccessToken: 'token-a', expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    });

    render(<QRCodeComandaPage />);
    const copy = await screen.findByRole('button', { name: 'Copiar Link Público' });
    fireEvent.click(copy);
    expect(writeText).toHaveBeenLastCalledWith('http://localhost/acesso-cliente/comanda-a');

    fireEvent.click(screen.getByRole('button', { name: /Gerar QR Seguro/i }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Reemitir QR Seguro/i })).toBeInTheDocument());
    fireEvent.click(copy);
    expect(writeText).toHaveBeenLastCalledWith('http://localhost/acesso-cliente/comanda-a#cap=token-a');
  });

  it('download e print usam o mesmo QR renderizado após emissão segura', async () => {
    const serialized = '<svg data-value="secure-qr"></svg>';
    const serializeToString = jest.fn().mockReturnValue(serialized);
    Object.defineProperty(global, 'XMLSerializer', { configurable: true, value: jest.fn(() => ({ serializeToString })) });
    const createObjectURL = jest.fn().mockReturnValue('blob:qr');
    const revokeObjectURL = jest.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL });
    const click = jest.fn();
    const originalCreateElement = document.createElement.bind(document);
    jest.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const element = originalCreateElement(tagName);
      if (tagName === 'a') {
        Object.defineProperty(element, 'click', { configurable: true, value: click });
      }
      return element;
    }) as typeof document.createElement);
    const print = jest.fn();
    const printWindow = { document: { write: jest.fn(), close: jest.fn() }, print };
    jest.spyOn(window, 'open').mockReturnValue(printWindow as unknown as Window);
    (getAllComandas as jest.Mock).mockResolvedValue([{
      id: 'comanda-a', status: 'ABERTA', cliente: { nome: 'Cliente A' }, mesa: { numero: 1 },
    }]);
    (issuePublicComandaAccess as jest.Mock).mockResolvedValue({
      comandaId: 'comanda-a', publicAccessToken: 'token-a', expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    });

    render(<QRCodeComandaPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Gerar QR Seguro/i }));
    await waitFor(() => expect(screen.getByTestId('qr-code')).toHaveAttribute('data-value', expect.stringContaining('#cap=token-a')));
    fireEvent.click(screen.getByRole('button', { name: 'Baixar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Imprimir' }));

    expect(serializeToString).toHaveBeenCalledWith(expect.objectContaining({ id: 'qr-comanda-a' }));
    expect(createObjectURL).toHaveBeenCalled();
    expect(printWindow.document.write).toHaveBeenCalledWith(expect.stringContaining('data-value="http://localhost/acesso-cliente/comanda-a#cap=token-a"'));
    expect(print).toHaveBeenCalledTimes(1);
  });
});
