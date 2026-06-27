import { Comanda, ComandaStatus } from '@/types/comanda';
import {
  filtrarComandasQr,
  getClienteNomeComanda,
  getComandaCodigo,
  getLocalComanda,
  ordenarComandasQr,
} from '../qrcodeComanda';

const baseComanda: Comanda = {
  id: 'be46fa48-1111-2222-3333-aaaaaaaaaaaa',
  status: ComandaStatus.ABERTA,
  dataAbertura: '2026-06-27T10:00:00.000Z',
  pedidos: [],
};

function makeComanda(overrides: Partial<Comanda>): Comanda {
  return { ...baseComanda, ...overrides };
}

describe('qrcodeComanda utils', () => {
  it('lista card com nome real do cliente', () => {
    const comanda = makeComanda({ cliente: { id: 'c1', nome: 'Heber Silva', cpf: '12345678901' } });

    expect(getClienteNomeComanda(comanda)).toBe('Heber Silva');
  });

  it('comanda sem cliente mostra Cliente não identificado', () => {
    expect(getClienteNomeComanda(baseComanda)).toBe('Cliente não identificado');
  });

  it('lista mesa correta com ambiente', () => {
    const comanda = makeComanda({
      mesa: { id: 'm1', numero: 1, status: 'OCUPADA' as any, ambiente: { id: 'a1', nome: 'Salão' } as any },
    });

    expect(getLocalComanda(comanda)).toBe('Mesa 1 - Salão');
  });

  it('lista ponto de entrega correto', () => {
    const comanda = makeComanda({
      pontoEntrega: { id: 'p1', nome: 'Varanda 3', ativo: true } as any,
    });

    expect(getLocalComanda(comanda)).toBe('Ponto de entrega: Varanda 3');
  });

  it('comanda sem mesa/ponto mostra Balcão / Sem mesa', () => {
    expect(getLocalComanda(baseComanda)).toBe('Balcão / Sem mesa');
  });

  it('busca por nome, CPF com máscara, CPF sem máscara e telefone', () => {
    const comanda = makeComanda({
      cliente: {
        id: 'c1',
        nome: 'Maria Oliveira',
        cpf: '12345678901',
        telefone: '11987654321',
      },
    });

    expect(filtrarComandasQr([comanda], 'maria', 'TODAS')).toHaveLength(1);
    expect(filtrarComandasQr([comanda], '123.456.789-01', 'TODAS')).toHaveLength(1);
    expect(filtrarComandasQr([comanda], '12345678901', 'TODAS')).toHaveLength(1);
    expect(filtrarComandasQr([comanda], '(11) 98765-4321', 'TODAS')).toHaveLength(1);
  });

  it('busca por mesa, ponto de entrega e código/id da comanda', () => {
    const comandaMesa = makeComanda({
      id: 'aaaaaaaa-1111-2222-3333-aaaaaaaaaaaa',
      mesa: { id: 'mesa-uuid-1', numero: 12, status: 'OCUPADA' as any, ambiente: { id: 'a1', nome: 'Salão' } as any },
    });
    const comandaPonto = makeComanda({
      id: 'bbbbbbbb-1111-2222-3333-aaaaaaaaaaaa',
      codigo: 'CMD-001',
      pontoEntrega: { id: 'ponto-uuid-1', nome: 'Deck Externo', ativo: true } as any,
    });

    expect(filtrarComandasQr([comandaMesa, comandaPonto], '12', 'TODAS')).toEqual([comandaMesa]);
    expect(filtrarComandasQr([comandaMesa, comandaPonto], 'deck', 'TODAS')).toEqual([comandaPonto]);
    expect(filtrarComandasQr([comandaMesa, comandaPonto], 'CMD-001', 'TODAS')).toEqual([comandaPonto]);
    expect(filtrarComandasQr([comandaMesa, comandaPonto], 'aaaaaaaa-1111', 'TODAS')).toEqual([comandaMesa]);
  });

  it('filtra por status e ordena por status', () => {
    const aberta = makeComanda({ id: 'a', status: ComandaStatus.ABERTA });
    const paga = makeComanda({ id: 'p', status: ComandaStatus.PAGA });

    expect(filtrarComandasQr([aberta, paga], '', ComandaStatus.PAGA)).toEqual([paga]);
    expect(ordenarComandasQr([paga, aberta], 'status')).toEqual([aberta, paga]);
  });

  it('usa código existente ou id como código de recuperação', () => {
    expect(getComandaCodigo(makeComanda({ codigo: 'CMD-001' }))).toBe('CMD-001');
    expect(getComandaCodigo(baseComanda)).toBe(baseComanda.id);
  });
});
