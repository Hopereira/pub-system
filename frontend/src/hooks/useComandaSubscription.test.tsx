import React from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { getPublicComandaById } from '@/services/comandaService';
import { logger } from '@/lib/logger';
import { useComandaSubscription } from './useComandaSubscription';

jest.mock('socket.io-client', () => ({
  io: (...args: unknown[]) => mockIo(...args),
}));

jest.mock('@/services/comandaService', () => ({
  getPublicComandaById: jest.fn(),
}));

jest.mock('@/lib/logger', () => ({
  logger: {
    socket: jest.fn(),
    warn: jest.fn(),
    info: jest.fn(),
    error: jest.fn(),
  },
}));

const mockIo = jest.fn();
const mockedGetPublicComandaById = getPublicComandaById as jest.Mock;
const mockedLogger = logger as jest.Mocked<typeof logger>;

type TestSocket = {
  connected: boolean;
  id: string;
  handlers: Map<string, (...args: any[]) => void>;
  on: jest.Mock;
  emit: jest.Mock;
  disconnect: jest.Mock;
};

const createSocket = (id: string): TestSocket => {
  const socket = {
    connected: false,
    id,
    handlers: new Map<string, (...args: any[]) => void>(),
    on: jest.fn(),
    emit: jest.fn(),
    disconnect: jest.fn(),
  } as TestSocket;

  socket.on.mockImplementation((event: string, handler: (...args: any[]) => void) => {
    socket.handlers.set(event, handler);
    return socket;
  });

  return socket;
};

const Harness = ({ comandaId, token }: { comandaId: string; token?: string | null }) => {
  useComandaSubscription(comandaId, token);
  return null;
};

const publicComanda = (id: string, publicAccessToken?: string) => ({
  id,
  status: 'ABERTA',
  pedidos: [],
  ...(publicAccessToken ? { publicAccessToken } : {}),
});

describe('useComandaSubscription public capability lifecycle', () => {
  beforeEach(() => {
    mockedGetPublicComandaById.mockResolvedValue(publicComanda('comanda-a'));
  });

  afterEach(() => {
    cleanup();
    jest.clearAllMocks();
  });

  it('uses the stored token in the first public join without a legacy string join', async () => {
    const socket = createSocket('socket-a');
    mockIo.mockReturnValue(socket);

    render(<Harness comandaId="comanda-a" token="token-a" />);
    await waitFor(() => expect(mockedGetPublicComandaById).toHaveBeenCalledWith('comanda-a'));

    socket.connected = true;
    await act(async () => { socket.handlers.get('connect')?.(); });

    expect(socket.emit).toHaveBeenCalledWith(
      'join_comanda',
      { comandaId: 'comanda-a', publicAccessToken: 'token-a' },
      expect.any(Function),
    );
    expect(socket.emit.mock.calls).not.toContainEqual(['join_comanda', 'comanda-a']);
  });

  it('waits for the legacy GET token instead of sending a rejected first join', async () => {
    const socket = createSocket('socket-a');
    let resolveGet: ((value: unknown) => void) | undefined;
    mockedGetPublicComandaById.mockReturnValue(new Promise((resolve) => { resolveGet = resolve; }));
    mockIo.mockReturnValue(socket);

    render(<Harness comandaId="comanda-a" />);
    socket.connected = true;
    await act(async () => { socket.handlers.get('connect')?.(); });
    expect(socket.emit.mock.calls.filter(([event]) => event === 'join_comanda')).toHaveLength(0);

    await act(async () => { resolveGet?.(publicComanda('comanda-a', 'get-token')); });
    await waitFor(() => expect(socket.emit).toHaveBeenCalledWith(
      'join_comanda',
      { comandaId: 'comanda-a', publicAccessToken: 'get-token' },
      expect.any(Function),
    ));
    expect(socket.emit.mock.calls).not.toContainEqual(['join_comanda', 'comanda-a']);
  });

  it('reuses the current token on reconnect and replaces it when the prop changes', async () => {
    const firstSocket = createSocket('socket-a');
    const secondSocket = createSocket('socket-b');
    mockIo.mockReturnValueOnce(firstSocket).mockReturnValueOnce(secondSocket);

    const view = render(<Harness comandaId="comanda-a" token="token-a" />);
    await waitFor(() => expect(mockIo).toHaveBeenCalledTimes(1));

    firstSocket.connected = true;
    await act(async () => {
      firstSocket.handlers.get('connect')?.();
      firstSocket.handlers.get('connect')?.();
    });
    expect(firstSocket.emit).toHaveBeenCalledTimes(2);
    expect(firstSocket.emit.mock.calls[1][1]).toEqual({ comandaId: 'comanda-a', publicAccessToken: 'token-a' });

    view.rerender(<Harness comandaId="comanda-a" token="token-b" />);
    await waitFor(() => expect(mockIo).toHaveBeenCalledTimes(2));
    secondSocket.connected = true;
    await act(async () => { secondSocket.handlers.get('connect')?.(); });

    expect(firstSocket.disconnect).toHaveBeenCalled();
    expect(secondSocket.emit).toHaveBeenCalledWith(
      'join_comanda',
      { comandaId: 'comanda-a', publicAccessToken: 'token-b' },
      expect.any(Function),
    );
  });

  it('refreshes on public events without logging their payloads', async () => {
    const socket = createSocket('socket-a');
    mockIo.mockReturnValue(socket);

    render(<Harness comandaId="comanda-a" token="token-a" />);
    await waitFor(() => expect(mockedGetPublicComandaById).toHaveBeenCalledTimes(1));

    socket.handlers.get('novo_pedido')?.({ secret: 'not-for-logs' });
    socket.handlers.get('item_deixado_no_ambiente')?.({ garcom: { nome: 'private' } });

    await waitFor(() => expect(mockedGetPublicComandaById).toHaveBeenCalledTimes(3));
    expect(mockedLogger.info).toHaveBeenCalledWith(
      'Item deixado no ambiente recebido',
      { module: 'useComandaSubscription' },
    );
  });
});
