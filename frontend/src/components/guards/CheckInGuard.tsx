'use client';

import { Clock } from 'lucide-react';
import { useTurno } from '@/context/TurnoContext';
import { useAuth } from '@/context/AuthContext';
import { CardCheckIn } from '@/components/turno/CardCheckIn';

interface CheckInGuardProps {
  children: React.ReactNode;
}

/**
 * CheckInGuard
 *
 * Bloqueia acesso ao conteúdo operacional enquanto não houver check-in ativo.
 * Exibe o CardCheckIn + mensagem de bloqueio até o funcionário fazer check-in.
 * Aplica-se a todos os cargos que acessam painéis operacionais (GARCOM, COZINHEIRO,
 * BARTENDER, CAIXA e ADMIN quando operam nesses painéis).
 */
export function CheckInGuard({ children }: CheckInGuardProps) {
  const { user } = useAuth();
  const { temCheckIn, verificando } = useTurno();

  if (!user) return null;

  return (
    <>
      <div className="mb-4">
        <CardCheckIn funcionarioId={user.id} funcionarioNome={user.nome} />
      </div>

      {!verificando && !temCheckIn ? (
        <div className="flex flex-col items-center justify-center py-20 gap-4 text-center">
          <Clock className="h-16 w-16 text-amber-400" />
          <h2 className="text-2xl font-bold text-gray-700 dark:text-gray-200">
            Check-in obrigatório
          </h2>
          <p className="text-gray-500 dark:text-gray-400 max-w-sm">
            Faça seu check-in acima para começar a trabalhar e acessar este painel.
          </p>
        </div>
      ) : temCheckIn ? (
        <>{children}</>
      ) : null}
    </>
  );
}
