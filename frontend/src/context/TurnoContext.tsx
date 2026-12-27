'use client';

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useCallback,
  ReactNode,
} from 'react';
import { toast } from 'sonner';
import { useAuth } from './AuthContext';
import turnoService from '@/services/turnoService';
import { TurnoFuncionario, TurnoMeStatus } from '@/types/turno';
import { useSocket } from '@/context/SocketContext';
import { logger } from '@/lib/logger';

const POLLING_INTERVAL_MS = 15 * 60 * 1000; // 15 minutos
const WARNING_THRESHOLD_MINUTES = 30; // avisar quando restar ≤ 30 min

const ROLES_OPERACIONAIS = ['GARCOM', 'CAIXA', 'COZINHEIRO', 'COZINHA', 'BARTENDER'];

interface TurnoContextData {
  turnoAtivo: TurnoFuncionario | null;
  temCheckIn: boolean;
  verificando: boolean;
  turnoStatus: TurnoMeStatus | null;
  verificarTurno: () => Promise<void>;
  revalidarStatus: () => Promise<void>;
  setTurnoAtivo: (turno: TurnoFuncionario | null) => void;
}

const TurnoContext = createContext<TurnoContextData>({} as TurnoContextData);

export function TurnoProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { subscribe, unsubscribe } = useSocket();
  const [turnoAtivo, setTurnoAtivo] = useState<TurnoFuncionario | null>(null);
  const [verificando, setVerificando] = useState(true);
  const [turnoStatus, setTurnoStatus] = useState<TurnoMeStatus | null>(null);

  // Guard para evitar chamadas simultâneas de revalidação
  const revalidating = useRef(false);
  // Rastreia se expiração já foi notificada (evita toast duplicado)
  const expiredNotified = useRef(false);
  // Rastreia se aviso de ~30min foi exibido
  const warningNotified = useRef(false);

  const isOperational = user?.cargo ? ROLES_OPERACIONAIS.includes(user.cargo) : false;

  const verificarTurno = useCallback(async () => {
    if (!user?.id) {
      setVerificando(false);
      return;
    }

    if (user.cargo === 'SUPER_ADMIN' || user.cargo === 'ADMIN' || user.cargo === 'GERENTE') {
      setVerificando(false);
      setTurnoAtivo(null);
      return;
    }

    try {
      setVerificando(true);
      const turnos = await turnoService.getTurnosFuncionario(user.id);
      const ativo = turnos.find((t) => t.ativo && !t.checkOut);
      setTurnoAtivo(ativo || null);
    } catch (error) {
      logger.debug('Erro ao verificar turno', { module: 'TurnoContext', data: error });
      setTurnoAtivo(null);
    } finally {
      setVerificando(false);
    }
  }, [user?.id, user?.cargo]);

  /**
   * Revalida o status de turno via GET /turnos/me/status.
   * Somente para roles operacionais. Evita chamadas simultâneas.
   */
  const revalidarStatus = useCallback(async () => {
    if (!user?.id || !isOperational) return;
    if (revalidating.current) return;

    revalidating.current = true;
    try {
      const status = await turnoService.getMeuStatus();
      setTurnoStatus(status);

      if (status.requiresCheckIn && status.reason === 'TURNO_EXPIRED') {
        if (!expiredNotified.current) {
          expiredNotified.current = true;
          warningNotified.current = false;
          setTurnoAtivo(null);
          toast.warning(
            status.message ??
              'Seu turno foi encerrado automaticamente por segurança. Faça check-in novamente para continuar.',
            { duration: 10000, id: 'turno-expired' },
          );
        }
      } else if (status.requiresCheckIn && status.reason === 'NO_ACTIVE_TURNO') {
        // Turno não existia — atualiza estado silenciosamente
        setTurnoAtivo(null);
        expiredNotified.current = false;
      } else if (status.hasActiveTurno) {
        // Turno ativo — reset de flags
        expiredNotified.current = false;

        // Aviso quando restar ≤ 30 min
        if (
          !warningNotified.current &&
          status.minutesRemaining !== null &&
          status.minutesRemaining <= WARNING_THRESHOLD_MINUTES
        ) {
          warningNotified.current = true;
          toast.info(
            `Seu turno expira em aproximadamente ${status.minutesRemaining} minuto(s). Conclua suas atividades e faça check-out.`,
            { duration: 8000, id: 'turno-warning' },
          );
        }
      }
    } catch {
      // Falha de rede — não atualiza estado (evita limpar turno por erro transitório)
      logger.debug('Revalidação de turno falhou (rede)', { module: 'TurnoContext' });
    } finally {
      revalidating.current = false;
    }
  }, [user?.id, isOperational]);

  // Verificação inicial ao montar / trocar user
  useEffect(() => {
    verificarTurno();
    // Reset de flags ao trocar de usuário
    expiredNotified.current = false;
    warningNotified.current = false;
  }, [verificarTurno]);

  // Polling periódico — somente para roles operacionais
  useEffect(() => {
    if (!user?.id || !isOperational) return;

    // Revalida imediatamente ao montar
    revalidarStatus();

    const interval = setInterval(() => {
      revalidarStatus();
    }, POLLING_INTERVAL_MS);

    return () => clearInterval(interval);
  }, [user?.id, isOperational, revalidarStatus]);

  // Revalida ao recuperar foco da aba (visibilitychange)
  useEffect(() => {
    if (!user?.id || !isOperational) return;

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        logger.log('� Aba voltou ao foco — revalidando turno', { module: 'TurnoContext' });
        revalidarStatus();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [user?.id, isOperational, revalidarStatus]);

  // Revalida ao reconectar à internet
  useEffect(() => {
    if (!user?.id || !isOperational) return;

    const handleOnline = () => {
      logger.log('🌐 Conexão restaurada — revalidando turno', { module: 'TurnoContext' });
      revalidarStatus();
    };

    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [user?.id, isOperational, revalidarStatus]);

  // WebSocket: Escuta eventos de check-in e check-out em tempo real
  useEffect(() => {
    if (!user?.id) return;

    const handleCheckIn = (data: any) => {
      logger.log('🔔 Evento check-in recebido', { module: 'TurnoContext', data });
      if (data.funcionarioId === user.id || data.funcionario?.id === user.id) {
        logger.log('✅ Check-in do usuário atual detectado, atualizando...', { module: 'TurnoContext' });
        expiredNotified.current = false;
        warningNotified.current = false;
        verificarTurno();
        revalidarStatus();
      }
    };

    const handleCheckOut = (data: any) => {
      logger.log('🔔 Evento check-out recebido', { module: 'TurnoContext', data });
      if (data.funcionarioId === user.id || data.funcionario?.id === user.id) {
        logger.log('✅ Check-out do usuário atual detectado, limpando turno...', { module: 'TurnoContext' });
        setTurnoAtivo(null);
      }
    };

    const handleFuncionariosAtualizado = () => {
      logger.log('🔄 Lista de funcionários atualizada', { module: 'TurnoContext' });
      verificarTurno();
    };

    subscribe('funcionario_check_in', handleCheckIn);
    subscribe('funcionario_check_out', handleCheckOut);
    subscribe('funcionarios_ativos_atualizado', handleFuncionariosAtualizado);

    logger.log('🎧 Listeners de turno registrados', { module: 'TurnoContext' });

    return () => {
      unsubscribe('funcionario_check_in', handleCheckIn);
      unsubscribe('funcionario_check_out', handleCheckOut);
      unsubscribe('funcionarios_ativos_atualizado', handleFuncionariosAtualizado);
      logger.log('🔇 Listeners de turno removidos', { module: 'TurnoContext' });
    };
  }, [user?.id, subscribe, unsubscribe, verificarTurno, revalidarStatus]);

  const temCheckIn = !!turnoAtivo && turnoAtivo.ativo && !turnoAtivo.checkOut;

  return (
    <TurnoContext.Provider
      value={{
        turnoAtivo,
        temCheckIn,
        verificando,
        turnoStatus,
        verificarTurno,
        revalidarStatus,
        setTurnoAtivo,
      }}
    >
      {children}
    </TurnoContext.Provider>
  );
}

export function useTurno() {
  const context = useContext(TurnoContext);
  if (!context) {
    throw new Error('useTurno deve ser usado dentro de um TurnoProvider');
  }
  return context;
}
