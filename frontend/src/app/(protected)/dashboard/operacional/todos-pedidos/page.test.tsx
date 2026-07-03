import { carregarPedidosPorFiltro, TODOS_AMBIENTES_VALUE } from './pedidoFilter';
import { getPedidos, getPedidosPorAmbiente } from '@/services/pedidoService';

jest.mock('@/services/pedidoService', () => ({
  getPedidos: jest.fn(),
  getPedidosPorAmbiente: jest.fn(),
}));

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'func-1', nome: 'Admin Teste', cargo: 'ADMIN' } }),
}));

jest.mock('@/context/TurnoContext', () => ({
  useTurno: () => ({ temCheckIn: true, verificando: false }),
}));

jest.mock('@/components/turno/CardCheckIn', () => ({
  CardCheckIn: () => <div data-testid="card-check-in" />,
}));

jest.mock('@/services/ambienteService', () => ({
  getAmbientes: jest.fn(),
}));

jest.mock('@/lib/logger', () => ({
  logger: {
    log: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
    warn: jest.fn(),
  },
}));

jest.mock('sonner', () => ({
  toast: {
    error: jest.fn(),
  },
}));

describe('TodosPedidosPage filtros de ambiente', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getPedidos as jest.Mock).mockResolvedValue([]);
    (getPedidosPorAmbiente as jest.Mock).mockResolvedValue([]);
  });

  it('com filtro "todos", chama a busca global de pedidos', async () => {
    await carregarPedidosPorFiltro(TODOS_AMBIENTES_VALUE);

    expect(getPedidos).toHaveBeenCalledTimes(1);
    expect(getPedidosPorAmbiente).not.toHaveBeenCalled();
  });

  it('com filtro "todos", nao chama busca por ambiente com string vazia', async () => {
    await carregarPedidosPorFiltro(TODOS_AMBIENTES_VALUE);

    expect(getPedidosPorAmbiente).not.toHaveBeenCalledWith('');
  });

  it('com ambiente UUID valido, chama busca por ambiente', async () => {
    const ambienteId = 'a1b2c3d4-e5f6-7890-1234-567890abcdef';

    await carregarPedidosPorFiltro(ambienteId);

    expect(getPedidos).not.toHaveBeenCalled();
    expect(getPedidosPorAmbiente).toHaveBeenCalledWith(ambienteId);
  });
});
