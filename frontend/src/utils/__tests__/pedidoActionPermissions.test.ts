import {
  canDeixarNoAmbiente,
  canEntregar,
  canRetirar,
  getAbaInicialPedidosProntos,
} from '../normalizePedidoOperacional';
import { PedidoStatus } from '@/types/pedido-status.enum';

const garcom = { id: 'garcom-1' };
const outroGarcom = { id: 'garcom-2' };

describe('pedido action permissions', () => {
  it('permite retirar apenas item pronto sem garçom responsável', () => {
    expect(canRetirar({ status: PedidoStatus.PRONTO, retiradoPorGarcomId: null }, garcom)).toBe(true);
    expect(canRetirar({ status: PedidoStatus.PRONTO, retiradoPorGarcomId: 'garcom-1' }, garcom)).toBe(false);
    expect(canRetirar({ status: PedidoStatus.RETIRADO, retiradoPorGarcomId: null }, garcom)).toBe(false);
  });

  it('permite entregar e deixar no ambiente apenas para o garçom que retirou', () => {
    const itemRetirado = {
      status: PedidoStatus.RETIRADO,
      retiradoPorGarcomId: 'garcom-1',
    };

    expect(canEntregar(itemRetirado, garcom)).toBe(true);
    expect(canDeixarNoAmbiente(itemRetirado, garcom)).toBe(true);
    expect(canEntregar(itemRetirado, outroGarcom)).toBe(false);
    expect(canDeixarNoAmbiente(itemRetirado, outroGarcom)).toBe(false);
  });

  it('nao permite pular direto de pronto para entregue ou deixado no ambiente', () => {
    const itemPronto = {
      status: PedidoStatus.PRONTO,
      retiradoPorGarcomId: null,
    };

    expect(canEntregar(itemPronto, garcom)).toBe(false);
    expect(canDeixarNoAmbiente(itemPronto, garcom)).toBe(false);
  });

  it('abre Minhas entregas quando nao ha prontos e existe item retirado', () => {
    expect(getAbaInicialPedidosProntos(2, 1)).toBe('prontos');
    expect(getAbaInicialPedidosProntos(0, 1)).toBe('caminho');
    expect(getAbaInicialPedidosProntos(0, 0, 1)).toBe('entregues');
    expect(getAbaInicialPedidosProntos(0, 0, 0)).toBe('prontos');
  });
});
