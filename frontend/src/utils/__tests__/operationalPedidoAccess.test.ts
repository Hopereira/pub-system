import {
  canBypassPedidoOperationalCheckIn,
  shouldBlockPedidoOperationalRead,
} from '../operationalPedidoAccess';

describe('operationalPedidoAccess', () => {
  it.each(['ADMIN', 'GERENTE'])(
    '%s pode visualizar pedidos operacionais sem check-in',
    (cargo) => {
      expect(canBypassPedidoOperationalCheckIn({ cargo })).toBe(true);
      expect(
        shouldBlockPedidoOperationalRead({
          user: { cargo },
          verificandoTurno: false,
          temCheckIn: false,
        }),
      ).toBe(false);
    },
  );

  it.each(['CAIXA', 'GARCOM', 'COZINHA', 'COZINHEIRO', 'BARTENDER'])(
    '%s sem check-in continua bloqueado',
    (cargo) => {
      expect(canBypassPedidoOperationalCheckIn({ cargo })).toBe(false);
      expect(
        shouldBlockPedidoOperationalRead({
          user: { cargo },
          verificandoTurno: false,
          temCheckIn: false,
        }),
      ).toBe(true);
    },
  );

  it('usuario sem tenant/autenticacao nao ganha bypass por cargo ausente', () => {
    expect(canBypassPedidoOperationalCheckIn(null)).toBe(false);
    expect(
      shouldBlockPedidoOperationalRead({
        user: null,
        verificandoTurno: false,
        temCheckIn: false,
      }),
    ).toBe(true);
  });

  it('mantem acesso atual para cargos operacionais com check-in ativo', () => {
    expect(
      shouldBlockPedidoOperationalRead({
        user: { cargo: 'GARCOM' },
        verificandoTurno: false,
        temCheckIn: true,
      }),
    ).toBe(false);
  });

  it('nao bloqueia enquanto o turno ainda esta verificando', () => {
    expect(
      shouldBlockPedidoOperationalRead({
        user: { cargo: 'COZINHA' },
        verificandoTurno: true,
        temCheckIn: false,
      }),
    ).toBe(false);
  });
});
