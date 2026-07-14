import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import PlanUpgradePage from './page';
import api from '@/services/api';
import paymentService from '@/services/paymentService';

jest.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', email: 'admin@pub.test', nome: 'Admin Pub' },
  }),
}));

jest.mock('@/hooks/usePlanFeatures', () => ({
  __esModule: true,
  Feature: {},
  invalidatePlanFeaturesCache: jest.fn(),
  usePlanFeatures: () => ({
    currentPlan: null,
    planInfo: null,
    loading: false,
    resolved: false,
  }),
}));

jest.mock('@/services/api', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
  },
}));

jest.mock('@/services/planService', () => ({
  __esModule: true,
  default: {
    getPublicPlans: jest.fn().mockResolvedValue([
      { code: 'FREE', priceMonthly: 0, priceYearly: 0, isPopular: false },
      { code: 'BASIC', priceMonthly: 49, priceYearly: 490, isPopular: false },
      { code: 'PRO', priceMonthly: 99, priceYearly: 990, isPopular: true },
      { code: 'ENTERPRISE', priceMonthly: 199, priceYearly: 1990, isPopular: false },
    ]),
  },
}));

jest.mock('@/services/paymentCheckoutIdempotency', () => ({
  getCheckoutIdempotencyKey: jest.fn(() => ({ key: 'checkout-key' })),
}));

jest.mock('@/services/paymentService', () => ({
  __esModule: true,
  GatewayHomologationStatus: {
    SANDBOX_ONLY: 'SANDBOX_ONLY',
  },
  default: {
    getAvailableGateways: jest.fn().mockResolvedValue([
      {
        gateway: 'mercadopago',
        displayName: 'Mercado Pago',
        sandbox: false,
        homologationStatus: 'PRODUCTION',
      },
    ]),
    createCheckout: jest.fn().mockResolvedValue({ success: false, error: 'checkout bloqueado no teste' }),
  },
}));

const mockedApi = api as jest.Mocked<typeof api>;
const mockedPaymentService = paymentService as jest.Mocked<typeof paymentService>;

const plans = ['FREE', 'BASIC', 'PRO', 'ENTERPRISE'];

function compareResponse(currentPlano: string) {
  return {
    currentPlano,
    planos: plans.map((plano) => ({
      plano,
      isCurrent: plano === currentPlano.toUpperCase(),
      features: { pedidos: true },
      limits: {
        maxMesas: 5,
        maxFuncionarios: 2,
        maxProdutos: 30,
        maxAmbientes: 1,
        maxEventos: 0,
        storageGB: 1,
      },
      allFeatures: ['pedidos'],
      upgradeFeatures: ['analytics'],
    })),
  };
}

function mockCompare(value: unknown) {
  mockedApi.get.mockImplementation((url: string) => {
    if (url === '/plan/compare') {
      return Promise.resolve({ data: value });
    }
    return Promise.resolve({ data: [] });
  });
}

describe('PlanUpgradePage current plan state', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.alert = jest.fn();
    mockCompare(compareResponse('FREE'));
  });

  it.each(['FREE', 'BASIC', 'PRO', 'ENTERPRISE'])('marca %s somente quando backend confirma explicitamente', async (plan) => {
    mockCompare(compareResponse(plan));

    const { container } = render(<PlanUpgradePage />);

    await waitFor(() => {
      const currentCard = container.querySelector(`[data-help-id="plano-card-${plan.toLowerCase()}"]`);
      expect(currentCard).toHaveTextContent('PLANO ATUAL');
    });
  });

  it('normaliza resposta lowercase enterprise', async () => {
    mockCompare(compareResponse('enterprise'));

    const { container } = render(<PlanUpgradePage />);

    await waitFor(() => {
      expect(container.querySelector('[data-help-id="plano-card-enterprise"]')).toHaveTextContent('PLANO ATUAL');
    });
  });

  it('erro nao marca FREE como plano atual', async () => {
    mockedApi.get.mockImplementation((url: string) => {
      if (url === '/plan/compare') {
        return Promise.reject({ response: { data: { message: 'Tenant não resolvido' } } });
      }
      return Promise.resolve({ data: [] });
    });

    render(<PlanUpgradePage />);

    await screen.findByText('Não foi possível carregar seu plano atual');
    expect(screen.queryByText('PLANO ATUAL')).not.toBeInTheDocument();
  });

  it('resposta incompleta mostra unknown e nao marca FREE', async () => {
    mockCompare({ currentPlano: null, planos: [] });

    render(<PlanUpgradePage />);

    await screen.findByText('Plano atual indisponível');
    expect(screen.queryByText('PLANO ATUAL')).not.toBeInTheDocument();
  });

  it('downgrade fica desabilitado e nao chama checkout', async () => {
    mockCompare(compareResponse('PRO'));

    const { container } = render(<PlanUpgradePage />);

    await waitFor(() => expect(container.querySelector('[data-help-id="plano-card-basic"]')).toBeInTheDocument());
    const basicCard = container.querySelector('[data-help-id="plano-card-basic"]') as HTMLElement;
    const downgradeButton = within(basicCard).getByRole('button', {
      name: /downgrade disponível em breve/i,
    });

    expect(downgradeButton).toBeDisabled();
    fireEvent.click(downgradeButton);

    expect(mockedPaymentService.createCheckout).not.toHaveBeenCalled();
  });

  it('upgrade para plano superior continua chamando checkout apos selecionar gateway', async () => {
    mockCompare(compareResponse('PRO'));

    const { container } = render(<PlanUpgradePage />);

    await waitFor(() => expect(container.querySelector('[data-help-id="plano-card-enterprise"]')).toBeInTheDocument());
    const enterpriseCard = container.querySelector('[data-help-id="plano-card-enterprise"]') as HTMLElement;

    fireEvent.click(within(enterpriseCard).getByRole('button', { name: /fazer upgrade/i }));
    fireEvent.click(await screen.findByRole('button', { name: /mercado pago/i }));

    await waitFor(() => {
      expect(mockedPaymentService.createCheckout).toHaveBeenCalledWith(
        expect.objectContaining({ targetPlan: 'ENTERPRISE' }),
        'checkout-key',
      );
    });
  });
});
