// Caminho: frontend/src/hooks/useComandaSubscription.ts

import { useState, useEffect, useRef, useCallback } from 'react';
import { Comanda, ComandaStatus } from '@/types/comanda';
import { getPublicComandaById, PublicComandaResponse } from '@/services/comandaService';
import { io, Socket } from 'socket.io-client';
import { Pedido } from '@/types/pedido';
import { logger } from '@/lib/logger';

const SOCKET_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';

type JoinResponse = { success: boolean; error?: string };

type TokenResolution = {
  comandaId: string | null;
  resolved: boolean;
};

export const useComandaSubscription = (
  comandaId: string | null,
  publicAccessToken?: string | null,
) => {
  const [comanda, setComanda] = useState<PublicComandaResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [changedPedidos, setChangedPedidos] = useState<Set<string>>(new Set());
  const [audioConsentNeeded, setAudioConsentNeeded] = useState(true);
  const [isAudioAllowed, setIsAudioAllowed] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const comandaAnteriorRef = useRef<Comanda | null>(null);
  const tokenRef = useRef<string | null>(publicAccessToken ?? null);
  const tokenResolutionRef = useRef<TokenResolution>({
    comandaId,
    resolved: Boolean(publicAccessToken),
  });
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    audioRef.current = new Audio('/notification.mp3');
  }, []);

  useEffect(() => {
    tokenRef.current = publicAccessToken ?? null;
    tokenResolutionRef.current = {
      comandaId,
      resolved: Boolean(publicAccessToken),
    };
  }, [comandaId, publicAccessToken]);

  const handleAllowAudio = useCallback(() => {
    setAudioConsentNeeded(false);
    setIsAudioAllowed(true);
    audioRef.current?.play().then(() => {
      audioRef.current?.pause();
      if (audioRef.current) audioRef.current.currentTime = 0;
    }).catch((audioError) => logger.error('Erro ao tocar áudio', {
      module: 'useComandaSubscription',
      error: audioError as Error,
    }));
  }, []);

  const handleJoinRejection = useCallback(() => {
    setError('Sua sessão da comanda não está autorizada ou pode ter expirado. Atualize a página para continuar.');
    logger.warn('join_comanda rejeitado', { module: 'useComandaSubscription' });
  }, []);

  const emitPublicJoin = useCallback((socket: Socket, id: string, token: string) => {
    socket.emit(
      'join_comanda',
      { comandaId: id, publicAccessToken: token },
      (response: JoinResponse) => {
        if (response && !response.success) {
          handleJoinRejection();
        }
      },
    );
    logger.socket('join_comanda enviado com publicAccessToken');
  }, [handleJoinRejection]);

  const fetchComanda = useCallback(async () => {
    if (!comandaId) return;

    try {
      const data = await getPublicComandaById(comandaId);

      if (comandaAnteriorRef.current && audioRef.current && data) {
        const novosPedidosAlterados = new Set<string>();
        data.pedidos?.forEach((pedidoNovo) => {
          const pedidoAntigo = comandaAnteriorRef.current?.pedidos?.find((pedido) => pedido.id === pedidoNovo.id);
          pedidoNovo.itens.forEach((itemNovo) => {
            const itemAntigo = pedidoAntigo?.itens.find((item) => item.id === itemNovo.id);
            if (itemAntigo && itemAntigo.status !== itemNovo.status) {
              novosPedidosAlterados.add(pedidoNovo.id);
            }
          });
        });

        if (novosPedidosAlterados.size > 0) {
          if (isAudioAllowed) {
            audioRef.current.play().catch((audioError) => logger.error('Erro ao tocar áudio', {
              module: 'useComandaSubscription',
              error: audioError as Error,
            }));
          }
          setChangedPedidos(novosPedidosAlterados);
          setTimeout(() => setChangedPedidos(new Set()), 3000);
        }
      }

      setComanda(data);
      comandaAnteriorRef.current = data;

      if (data?.publicAccessToken && !tokenRef.current) {
        tokenRef.current = data.publicAccessToken;
        if (socketRef.current?.connected && data.id) {
          emitPublicJoin(socketRef.current, data.id, data.publicAccessToken);
        }
      }

      if (tokenResolutionRef.current.comandaId === comandaId) {
        tokenResolutionRef.current.resolved = true;
      }
    } catch (fetchError) {
      setError('Comanda não encontrada ou inválida.');
      logger.error('Erro ao buscar comanda', {
        module: 'useComandaSubscription',
        error: fetchError as Error,
      });
    } finally {
      if (tokenResolutionRef.current.comandaId === comandaId) {
        tokenResolutionRef.current.resolved = true;
      }
      setIsLoading(false);
    }
  }, [comandaId, emitPublicJoin, isAudioAllowed]);

  useEffect(() => {
    if (comandaId) {
      setIsLoading(true);
      fetchComanda();
    } else {
      setError('ID da comanda não fornecido.');
      setIsLoading(false);
    }
  }, [comandaId, fetchComanda]);

  useEffect(() => {
    if (!comandaId) return;

    const socket: Socket = io(SOCKET_URL);
    socketRef.current = socket;

    socket.on('connect', () => {
      logger.socket(`Conectado: ${socket.id}`);
      const activeToken = tokenRef.current;

      if (activeToken) {
        emitPublicJoin(socket, comandaId, activeToken);
        return;
      }

      // O backend rejeita o payload legacy para clientes públicos. Aguarde o
      // GET legado terminar para fazer somente o join público verificado.
      if (!tokenResolutionRef.current.resolved) {
        return;
      }
    });

    socket.on('disconnect', () => logger.socket('Desconectado'));

    socket.on('novo_pedido', () => {
      fetchComanda();
    });

    socket.on('status_atualizado', (pedidoAtualizado: Pedido) => {
      if (pedidoAtualizado.comanda?.id === comandaId) {
        fetchComanda();
      }
    });

    socket.on('comanda_atualizada', (comandaAtualizada: Comanda) => {
      logger.socket(`Evento comanda_atualizada recebido: ${comandaAtualizada.id}, status: ${comandaAtualizada.status}`);
      if (comandaAtualizada.id === comandaId) {
        if (comandaAtualizada.status === ComandaStatus.FECHADA || comandaAtualizada.status === ComandaStatus.PAGA) {
          logger.socket('Comanda fechada/paga - atualizando estado diretamente');
          setComanda((previous) => previous ? { ...previous, status: comandaAtualizada.status } : previous);
        }
        fetchComanda();
      }
    });

    socket.on('item_deixado_no_ambiente', () => {
      logger.info('Item deixado no ambiente recebido', { module: 'useComandaSubscription' });
      fetchComanda();

      if (isAudioAllowed && audioRef.current) {
        audioRef.current.play().catch((audioError) => logger.error('Erro ao tocar áudio', {
          module: 'useComandaSubscription',
          error: audioError as Error,
        }));
      }
    });

    return () => {
      if (socketRef.current === socket) {
        socketRef.current = null;
      }
      socket.disconnect();
    };
  }, [comandaId, emitPublicJoin, fetchComanda, isAudioAllowed, publicAccessToken]);

  return { comanda, isLoading, error, changedPedidos, audioConsentNeeded, handleAllowAudio };
};
