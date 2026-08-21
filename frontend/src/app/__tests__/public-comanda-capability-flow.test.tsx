import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react';
import EventoClientPage from '../evento/[id]/EventoClientPage';
import EntradaClienteFormulario from '../entrada/[eventoId]/EntradaClienteFormulario';

const mockPush = jest.fn();
const futureExpiry = new Date(Date.now() + 60_000).toISOString();
const publicResponse = {
  comanda: { id: 'comanda-new' },
  publicAccessToken: 'fake-capability-token',
  expiresAt: futureExpiry,
};

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('next/image', () => ({
  __esModule: true,
  default: (props: React.ImgHTMLAttributes<HTMLImageElement> & { fill?: boolean; priority?: boolean }) => {
    const imageProps = { ...props };
    delete imageProps.fill;
    delete imageProps.priority;
    return <img {...imageProps} alt={props.alt ?? ''} />;
  },
}));

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

jest.mock('sonner', () => ({
  toast: {
    success: jest.fn(),
    info: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock('lucide-react', () => ({
  KeyRound: () => <span />,
  Loader2: () => <span />,
}));

jest.mock('react-hook-form', () => ({
  useForm: () => ({
    control: {},
    handleSubmit: (submit: (values: Record<string, string>) => unknown) => (event: React.FormEvent) => {
      event.preventDefault();
      return submit({
        nome: 'Cliente Teste',
        cpf: '123.456.789-09',
        email: 'cliente@example.test',
        celular: '21999998888',
      });
    },
  }),
}));

jest.mock('@hookform/resolvers/zod', () => ({
  zodResolver: jest.fn(),
}));

jest.mock('@/components/ui/form', () => ({
  Form: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  FormControl: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  FormField: ({ render: renderField }: { render: (props: { field: Record<string, unknown> }) => React.ReactNode }) => (
    <>{renderField({ field: { value: '', onChange: jest.fn() } })}</>
  ),
  FormItem: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  FormLabel: ({ children }: { children: React.ReactNode }) => <label>{children}</label>,
  FormMessage: () => null,
}));

jest.mock('@/components/ui/button', () => ({
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props}>{children}</button>,
}));

jest.mock('@/components/ui/card', () => ({
  Card: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  CardContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  CardDescription: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  CardHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  CardTitle: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

jest.mock('@/components/ui/input', () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
}));

jest.mock('@/services/comandaService', () => ({
  abrirComandaPublica: jest.fn(),
}));

jest.mock('@/services/clienteService', () => ({
  createCliente: jest.fn().mockResolvedValue({ id: 'cliente-1', nome: 'Cliente Teste' }),
  getClienteByCpf: jest.fn().mockResolvedValue({ id: 'cliente-1', nome: 'Cliente Teste' }),
  findOrCreateClient: jest.fn().mockResolvedValue({ id: 'cliente-1', nome: 'Cliente Teste' }),
}));

jest.mock('@/lib/public-comanda-capability', () => ({
  storePublicComandaCapability: jest.fn(),
}));

const mockAbrirComandaPublica = jest.requireMock('@/services/comandaService').abrirComandaPublica as jest.Mock;
const mockStoreCapability = jest.requireMock('@/lib/public-comanda-capability').storePublicComandaCapability as jest.Mock;

const evento = {
  id: 'evento-1',
  titulo: 'Evento Teste',
  valor: 0,
} as never;

const paginaEvento = {
  id: 'pagina-evento-1',
  titulo: 'Evento Teste',
  urlImagem: '',
  corPrimaria: '#7c3aed',
  fonte: 'Inter',
  tamanhoFonte: 24,
} as never;

const submitForm = async (container: HTMLElement) => {
  const form = container.querySelector('form');
  expect(form).not.toBeNull();
  fireEvent.submit(form as HTMLFormElement);
  await waitFor(() => expect(mockPush).toHaveBeenCalled());
};

describe('public comanda capability flow', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAbrirComandaPublica.mockResolvedValue(publicResponse);
    mockStoreCapability.mockReturnValue(true);
  });

  it('stores Evento capability before navigating to the comanda portal', async () => {
    const { container } = render(
      <EventoClientPage evento={evento} paginaEvento={paginaEvento} mesaId="mesa-1" />,
    );

    await submitForm(container);

    expect(mockStoreCapability).toHaveBeenCalledWith(
      'comanda-new',
      'fake-capability-token',
      futureExpiry,
    );
    expect(mockPush).toHaveBeenCalledWith('/portal-cliente/comanda-new');
    expect(mockStoreCapability.mock.invocationCallOrder[0]).toBeLessThan(mockPush.mock.invocationCallOrder[0]);
  });

  it('preserves Evento duplicate redirect without fabricating a capability', async () => {
    mockAbrirComandaPublica.mockRejectedValueOnce({
      response: {
        status: 400,
        data: { message: 'Cliente já possui uma comanda aberta (ID: 123e4567-e89b-12d3-a456-426614174000).' },
      },
    });

    const { container } = render(
      <EventoClientPage evento={evento} paginaEvento={paginaEvento} />,
    );

    const form = container.querySelector('form');
    expect(form).not.toBeNull();
    fireEvent.submit(form as HTMLFormElement);
    await waitFor(() => expect(mockAbrirComandaPublica).toHaveBeenCalled());
    await waitFor(() => expect(mockPush).toHaveBeenCalled());

    expect(mockPush).toHaveBeenCalledWith('/portal-cliente/123e4567-e89b-12d3-a456-426614174000');
    expect(mockStoreCapability).not.toHaveBeenCalled();
  });

  it('continues Evento navigation when sessionStorage cannot persist the capability', async () => {
    mockStoreCapability.mockReturnValue(false);

    const { container } = render(
      <EventoClientPage evento={evento} paginaEvento={paginaEvento} />,
    );

    await submitForm(container);

    expect(mockPush).toHaveBeenCalledWith('/portal-cliente/comanda-new');
    expect(mockPush).not.toHaveBeenCalledWith(expect.stringContaining('fake-capability-token'));
  });

  it('stores Entrada capability and navigates with the wrapper comanda id', async () => {
    const { container } = render(
      <EntradaClienteFormulario evento={evento} paginaEvento={paginaEvento} mesaId="mesa-1" />,
    );

    await submitForm(container);

    expect(mockStoreCapability).toHaveBeenCalledWith(
      'comanda-new',
      'fake-capability-token',
      futureExpiry,
    );
    expect(mockPush).toHaveBeenCalledWith('/portal-cliente/comanda-new');
  });
});
