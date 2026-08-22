import React from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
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
  const { error } = useComandaSubscription(comandaId, token);
  return error ? <div data-testid="subscription-error">{error}</div> : null;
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

    const ack = socket.emit.mock.calls[0][2] as (response: { success: boolean }) => void;
    await act(async () => { ack({ success: true }); });
    expect(screen.queryByTestId('subscription-error')).toBeNull();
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
    expect(JSON.stringify(secondSocket.emit.mock.calls)).not.toContain('token-a');
  });

  it('isolates comanda A token from comanda B on route and socket change', async () => {
    const firstSocket = createSocket('socket-a');
    const secondSocket = createSocket('socket-b');
    mockIo.mockReturnValueOnce(firstSocket).mockReturnValueOnce(secondSocket);

    const view = render(<Harness comandaId="comanda-a" token="token-a" />);
    await waitFor(() => expect(mockIo).toHaveBeenCalledTimes(1));
    firstSocket.connected = true;
    await act(async () => { firstSocket.handlers.get('connect')?.(); });

    view.rerender(<Harness comandaId="comanda-b" token="token-b" />);
    await waitFor(() => expect(mockIo).toHaveBeenCalledTimes(2));
    secondSocket.connected = true;
    await act(async () => { secondSocket.handlers.get('connect')?.(); });

    expect(firstSocket.disconnect).toHaveBeenCalled();
    expect(secondSocket.emit).toHaveBeenCalledWith(
      'join_comanda',
      { comandaId: 'comanda-b', publicAccessToken: 'token-b' },
      expect.any(Function),
    );
    expect(JSON.stringify(secondSocket.emit.mock.calls)).not.toContain('token-a');
  });

  it('does not join comanda B while its GET is pending and joins only with GET token', async () => {
    const firstSocket = createSocket('socket-a');
    const secondSocket = createSocket('socket-b');
    let resolveB: ((value: unknown) => void) | undefined;
    mockedGetPublicComandaById.mockImplementation((id: string) => (
      id === 'comanda-a'
        ? Promise.resolve(publicComanda('comanda-a'))
        : new Promise((resolve) => { resolveB = resolve; })
    ));
    mockIo.mockReturnValueOnce(firstSocket).mockReturnValueOnce(secondSocket);

    const view = render(<Harness comandaId="comanda-a" token="token-a" />);
    await waitFor(() => expect(mockIo).toHaveBeenCalledTimes(1));
    firstSocket.connected = true;
    await act(async () => { firstSocket.handlers.get('connect')?.(); });

    view.rerender(<Harness comandaId="comanda-b" />);
    await waitFor(() => expect(mockedGetPublicComandaById).toHaveBeenCalledWith('comanda-b'));
    await waitFor(() => expect(mockIo).toHaveBeenCalledTimes(2));
    secondSocket.connected = true;
    await act(async () => { secondSocket.handlers.get('connect')?.(); });

    expect(secondSocket.emit.mock.calls.filter(([event]) => event === 'join_comanda')).toHaveLength(0);
    expect(JSON.stringify(secondSocket.emit.mock.calls)).not.toContain('token-a');

    await act(async () => { resolveB?.(publicComanda('comanda-b', 'token-b')); });
    await waitFor(() => expect(secondSocket.emit).toHaveBeenCalledWith(
      'join_comanda',
      { comandaId: 'comanda-b', publicAccessToken: 'token-b' },
      expect.any(Function),
    ));
    expect(JSON.stringify(secondSocket.emit.mock.calls)).not.toContain('token-a');
  });

  it('does not join when GET resolves without a fallback token', async () => {
    const socket = createSocket('socket-a');
    let resolveGet: ((value: unknown) => void) | undefined;
    mockedGetPublicComandaById.mockReturnValue(new Promise((resolve) => { resolveGet = resolve; }));
    mockIo.mockReturnValue(socket);

    render(<Harness comandaId="comanda-a" />);
    await waitFor(() => expect(mockedGetPublicComandaById).toHaveBeenCalledWith('comanda-a'));
    socket.connected = true;
    await act(async () => { socket.handlers.get('connect')?.(); });
    expect(socket.emit.mock.calls.filter(([event]) => event === 'join_comanda')).toHaveLength(0);

    await act(async () => { resolveGet?.(publicComanda('comanda-a')); });
    await waitFor(() => expect(mockedGetPublicComandaById).toHaveBeenCalledTimes(1));
    expect(socket.emit.mock.calls.filter(([event]) => event === 'join_comanda')).toHaveLength(0);
  });

  it('surfaces generic ACK rejection semantics without exposing the token', async () => {
    const socket = createSocket('socket-a');
    mockIo.mockReturnValue(socket);

    render(<Harness comandaId="comanda-a" token="token-a-secret" />);
    await waitFor(() => expect(mockIo).toHaveBeenCalledTimes(1));
    socket.connected = true;
    await act(async () => { socket.handlers.get('connect')?.(); });

    const ack = socket.emit.mock.calls[0][2] as (response: { success: boolean; error?: string }) => void;
    await act(async () => {
      ack({ success: false, error: 'Acesso público da comanda não autorizado.' });
    });

    await waitFor(() => expect(screen.getByTestId('subscription-error')).toHaveTextContent(
      'não está autorizada ou pode ter expirado',
    ));
    expect(screen.getByTestId('subscription-error')).not.toHaveTextContent('token-a-secret');
    const loggerCalls = [
      ...mockedLogger.socket.mock.calls,
      ...mockedLogger.warn.mock.calls,
      ...mockedLogger.info.mock.calls,
      ...mockedLogger.error.mock.calls,
    ];
    expect(JSON.stringify(loggerCalls)).not.toContain('token-a-secret');
    expect(JSON.stringify(loggerCalls)).not.toContain('Acesso público da comanda não autorizado.');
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
    const loggerCalls = [
      ...mockedLogger.socket.mock.calls,
      ...mockedLogger.warn.mock.calls,
      ...mockedLogger.info.mock.calls,
      ...mockedLogger.error.mock.calls,
    ];
    expect(JSON.stringify(loggerCalls)).not.toContain('not-for-logs');
    expect(JSON.stringify(loggerCalls)).not.toContain('private');
  });
});
