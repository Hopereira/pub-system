import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import LandingPage from './page';

jest.mock('next/link', () => {
  return function MockLink({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
  }) {
    return (
      <a href={href} {...props}>
        {children}
      </a>
    );
  };
});

const basicPlan = {
  code: 'BASIC',
  name: 'Basic',
  description: 'Para bares pequenos',
  priceMonthly: 49,
  priceYearly: 499,
  features: ['pedidos', 'comandas', 'analytics'],
  limits: {
    maxMesas: 20,
    maxFuncionarios: 10,
    maxProdutos: 100,
    maxAmbientes: 3,
    maxEventos: 5,
    storageGB: 5,
  },
  isPopular: false,
};

const proPlan = {
  code: 'PRO',
  name: 'Pro',
  description: 'Para bares médios',
  priceMonthly: '199.90',
  priceYearly: '1990.00',
  features: ['pedidos', 'comandas', 'analytics', 'suporte_prioritario'],
  limits: {
    maxMesas: -1,
    maxFuncionarios: -1,
    maxProdutos: -1,
    maxAmbientes: -1,
    maxEventos: 20,
    storageGB: 20,
  },
  isPopular: true,
};

function mockFetchJson(data: unknown, ok = true) {
  (global.fetch as jest.Mock).mockResolvedValueOnce({
    ok,
    status: ok ? 200 : 500,
    json: jest.fn().mockResolvedValue(data),
  });
}

function textMatchesCurrency(value: string) {
  return (_content: string, node: Element | null) =>
    Boolean(node?.textContent?.replace(/\s/g, ' ').includes(value));
}

function expectCurrencyToBeVisible(value: string) {
  expect(screen.getAllByText(textMatchesCurrency(value)).length).toBeGreaterThan(0);
}

function expectCurrencyNotToBeVisible(value: string) {
  expect(screen.queryAllByText(textMatchesCurrency(value))).toHaveLength(0);
}

describe('LandingPage dynamic plan pricing', () => {
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    global.fetch = jest.fn();
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    window.localStorage.clear();
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
    jest.clearAllMocks();
  });

  it('carrega planos de /plans/public via proxy e mostra preço mensal vindo da API', async () => {
    mockFetchJson([basicPlan, proPlan]);

    render(<LandingPage />);

    await waitFor(() => {
      expect(screen.getByText('Basic')).toBeInTheDocument();
    });

    expect(global.fetch).toHaveBeenCalledWith('/api/proxy/plans/public', { cache: 'no-store' });
    expectCurrencyToBeVisible('R$ 49,00');
    expectCurrencyToBeVisible('R$ 199,90');
    expect(screen.queryByText(/R\$\s*99,00/)).not.toBeInTheDocument();
    expect(screen.queryByText(/R\$\s*990,00/)).not.toBeInTheDocument();
  });

  it('reflete mudança no mock da API sem fallback local', async () => {
    mockFetchJson([{ ...basicPlan, priceMonthly: 59, priceYearly: 599 }]);

    render(<LandingPage />);

    await waitFor(() => {
      expectCurrencyToBeVisible('R$ 59,00');
    });

    expectCurrencyNotToBeVisible('R$ 49,00');
  });

  it('durante loading não mostra preço hardcoded', () => {
    (global.fetch as jest.Mock).mockReturnValue(new Promise(() => {}));

    render(<LandingPage />);

    expect(screen.getByRole('status', { name: 'Carregando planos' })).toBeInTheDocument();
    expectCurrencyNotToBeVisible('R$ 49,00');
    expectCurrencyNotToBeVisible('R$ 199,00');
  });

  it('erro da API mostra mensagem segura, sem fallback financeiro, e retry refaz chamada', async () => {
    (global.fetch as jest.Mock)
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: jest.fn().mockResolvedValue([basicPlan]),
      });

    render(<LandingPage />);

    await waitFor(() => {
      expect(screen.getByText('Não foi possível carregar os planos agora.')).toBeInTheDocument();
    });
    expectCurrencyNotToBeVisible('R$ 49,00');

    fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));

    await waitFor(() => {
      expectCurrencyToBeVisible('R$ 49,00');
    });
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('lista vazia não cria planos artificiais', async () => {
    mockFetchJson([]);

    render(<LandingPage />);

    await waitFor(() => {
      expect(screen.getByText('Nenhum plano disponível no momento.')).toBeInTheDocument();
    });
    expect(screen.queryByText('Basic')).not.toBeInTheDocument();
    expectCurrencyNotToBeVisible('R$ 49,00');
  });

  it('filtra plano inativo quando o contrato incluir isActive', async () => {
    mockFetchJson([
      { ...basicPlan, isActive: false },
      { ...proPlan, isActive: true },
    ]);

    render(<LandingPage />);

    await waitFor(() => {
      expect(screen.getByText('Pro')).toBeInTheDocument();
    });
    expect(screen.queryByText('Basic')).not.toBeInTheDocument();
  });

  it('preço inválido não mostra NaN nem quebra os demais planos', async () => {
    mockFetchJson([
      { ...basicPlan, priceMonthly: 'invalid' },
      proPlan,
    ]);

    render(<LandingPage />);

    await waitFor(() => {
      expect(screen.getByText('Pro')).toBeInTheDocument();
    });
    expect(screen.queryByText('Basic')).not.toBeInTheDocument();
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
    expectCurrencyToBeVisible('R$ 199,90');
  });
});
