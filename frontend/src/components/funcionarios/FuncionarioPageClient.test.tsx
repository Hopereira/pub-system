import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import FuncionarioPageClient from './FuncionarioPageClient';
import { getFuncionarios } from '@/services/funcionarioService';
import { Funcionario } from '@/types/funcionario';

const mockSocketHandlers: Record<string, (...args: unknown[]) => void> = {};
const mockSocket = {
  on: jest.fn((event: string, callback: (...args: unknown[]) => void) => {
    mockSocketHandlers[event] = callback;
    return mockSocket;
  }),
  disconnect: jest.fn(),
};

jest.mock('socket.io-client', () => ({ io: jest.fn(() => mockSocket) }));
jest.mock('sonner', () => ({ toast: { info: jest.fn() } }));
jest.mock('@/context/AuthContext', () => ({ useAuth: () => ({ token: null }) }));
jest.mock('@/hooks/usePlanFeatures', () => ({
  usePlanFeatures: () => ({ getLimit: () => -1, loading: false }),
}));
jest.mock('@/components/plan/PlanUsageBanner', () => ({ PlanUsageBanner: () => null }));
jest.mock('@/components/help/HowToUseButton', () => ({ HowToUseButton: () => null }));
jest.mock('./FuncionarioFormDialog', () => () => null);
jest.mock('./FuncionarioDetailsDrawer', () => () => null);
jest.mock('@/services/funcionarioService', () => ({
  getFuncionarios: jest.fn(),
  deleteFuncionario: jest.fn(),
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

describe('FuncionarioPageClient refresh ordering', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.keys(mockSocketHandlers).forEach((event) => delete mockSocketHandlers[event]);
  });

  it('keeps the newest list when an earlier refresh resolves last', async () => {
    const initialRequest = deferred<Funcionario[]>();
    const refreshRequest = deferred<Funcionario[]>();
    jest.mocked(getFuncionarios)
      .mockReturnValueOnce(initialRequest.promise)
      .mockReturnValueOnce(refreshRequest.promise);

    render(<FuncionarioPageClient />);
    await waitFor(() => expect(getFuncionarios).toHaveBeenCalledTimes(1));

    act(() => {
      mockSocketHandlers['funcionario.online']?.({
        funcionarioId: 'employee-new',
        nome: 'Fresh Employee',
        cargo: 'GARCOM',
        terminal: 'Bar',
      });
    });
    await waitFor(() => expect(getFuncionarios).toHaveBeenCalledTimes(2));

    await act(async () => {
      refreshRequest.resolve([{ id: 'employee-new', nome: 'Fresh Employee' } as Funcionario]);
      await refreshRequest.promise;
    });
    expect(screen.getByText('Fresh Employee')).toBeInTheDocument();

    await act(async () => {
      initialRequest.resolve([{ id: 'employee-old', nome: 'Stale Employee' } as Funcionario]);
      await initialRequest.promise;
    });

    expect(screen.getByText('Fresh Employee')).toBeInTheDocument();
    expect(screen.queryByText('Stale Employee')).not.toBeInTheDocument();
  });
});
