import React, { useEffect } from 'react';
import { render, act } from '@testing-library/react';
import { SocketProvider, useSocket } from '../SocketContext';
import { io } from 'socket.io-client';

type SocketHandler = (data?: unknown) => void;

interface MockSocket {
  id: string;
  auth: Record<string, unknown>;
  connected: boolean;
  io: { on: jest.Mock };
  on: jest.Mock;
  off: jest.Mock;
  emit: jest.Mock;
  disconnect: jest.Mock;
  trigger: (event: string, payload?: unknown) => void;
}

const mockAuthState = {
  tokenRef: { current: null as string | null },
};

const createdSockets: MockSocket[] = [];

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => mockAuthState,
}));

jest.mock('socket.io-client', () => ({
  io: jest.fn(() => createMockSocket()),
}));

function createMockSocket(): MockSocket {
  const listeners = new Map<string, SocketHandler[]>();
  const socket: MockSocket = {
    id: `socket-${createdSockets.length + 1}`,
    auth: {},
    connected: false,
    io: {
      on: jest.fn(),
    },
    on: jest.fn((event: string, handler: SocketHandler) => {
      const handlers = listeners.get(event) ?? [];
      handlers.push(handler);
      listeners.set(event, handlers);
      return socket;
    }),
    off: jest.fn((event: string, handler?: SocketHandler) => {
      if (!listeners.has(event)) return socket;
      if (!handler) {
        listeners.delete(event);
        return socket;
      }

      const handlers = (listeners.get(event) ?? []).filter((item) => item !== handler);
      if (handlers.length === 0) {
        listeners.delete(event);
      } else {
        listeners.set(event, handlers);
      }
      return socket;
    }),
    emit: jest.fn(),
    disconnect: jest.fn(() => {
      socket.connected = false;
    }),
    trigger: (event: string, payload?: unknown) => {
      (listeners.get(event) ?? []).forEach((handler) => handler(payload));
    },
  };

  createdSockets.push(socket);
  return socket;
}

const mockIo = io as unknown as jest.Mock;

function Probe({ onEvent }: { onEvent: jest.Mock }) {
  const socket = useSocket();

  useEffect(() => {
    const handler = (payload?: unknown) => onEvent(payload);
    socket.subscribe('status_atualizado', handler);

    return () => {
      socket.unsubscribe('status_atualizado', handler);
    };
  }, [onEvent, socket]);

  return null;
}

describe('SocketContext', () => {
  beforeEach(() => {
    mockIo.mockClear();
    createdSockets.length = 0;
    mockAuthState.tokenRef.current = null;
  });

  it('preserva inscrições pendentes até o socket conectar', () => {
    const onEvent = jest.fn();
    let contextReconnect: (() => void) | null = null;

    function CaptureReconnect() {
      const socket = useSocket();

      useEffect(() => {
        contextReconnect = socket.reconnect;
      }, [socket]);

      return <Probe onEvent={onEvent} />;
    }

    render(
      <SocketProvider>
        <CaptureReconnect />
      </SocketProvider>,
    );

    expect(mockIo).not.toHaveBeenCalled();

    act(() => {
      mockAuthState.tokenRef.current = 'jwt-token';
      contextReconnect?.();
    });

    expect(mockIo).toHaveBeenCalledTimes(1);
    act(() => {
      createdSockets[0].trigger('status_atualizado', { id: 'pedido-1' });
    });

    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenCalledWith({ id: 'pedido-1' });
  });

  it('remove inscrições pendentes no cleanup antes do reconnect', () => {
    const onEvent = jest.fn();
    let contextReconnect: (() => void) | null = null;

    function CaptureReconnect() {
      const socket = useSocket();

      useEffect(() => {
        contextReconnect = socket.reconnect;
      }, [socket]);

      return <Probe onEvent={onEvent} />;
    }

    const { unmount } = render(
      <SocketProvider>
        <CaptureReconnect />
      </SocketProvider>,
    );

    unmount();

    act(() => {
      mockAuthState.tokenRef.current = 'jwt-token';
      contextReconnect?.();
    });

    expect(mockIo).toHaveBeenCalledTimes(1);
    act(() => {
      createdSockets[0].trigger('status_atualizado', { id: 'pedido-2' });
    });

    expect(onEvent).not.toHaveBeenCalled();
  });
});
