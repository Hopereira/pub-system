import {
  Injectable,
  CanActivate,
  ExecutionContext,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull } from 'typeorm';
import { TurnoFuncionario } from '../../modulos/turno/entities/turno-funcionario.entity';
import {
  isOperationalCargo,
  isEmployeeSessionExpired,
  getEmployeeSessionExpiresAt,
} from '../helpers/employee-session.helper';

/**
 * EmployeeSessionGuard
 *
 * Aplica a política de turno operacional de 8 horas:
 * - Só afeta cargos operacionais (CAIXA, GARCOM, COZINHEIRO, COZINHA, BARTENDER)
 * - Se o turno ativo atingiu 8h desde o check-in → faz checkout automático do turno
 * - O funcionário permanece logado no sistema — apenas o turno é encerrado
 * - ADMIN, GERENTE, SUPER_ADMIN sempre passam sem verificação
 * - Funcionário sem turno ativo passa normalmente
 *
 * Regra de negócio: login e sessão HTTP são independentes do turno de trabalho.
 * O limite de 8h controla o turno (check-in/check-out), não o acesso ao sistema.
 *
 * Deve ser usado APÓS JwtAuthGuard (depende de req.user populado).
 */
@Injectable()
export class EmployeeSessionGuard implements CanActivate {
  private readonly logger = new Logger(EmployeeSessionGuard.name);

  constructor(
    @InjectRepository(TurnoFuncionario)
    private readonly turnoRepository: Repository<TurnoFuncionario>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const user = request.user;

    // Sem user autenticado: JwtAuthGuard rejeita antes — não é nossa responsabilidade
    if (!user?.id || !user?.cargo) return true;

    // ADMIN, GERENTE, SUPER_ADMIN: regra não se aplica
    if (!isOperationalCargo(user.cargo)) return true;

    // Busca turno ativo do funcionário neste tenant usando raw repository
    // (não usa BaseTenantRepository para evitar dependência de escopo REQUEST)
    const turno = await this.turnoRepository.findOne({
      where: {
        funcionarioId: user.id,
        ativo: true,
        checkOut: IsNull(),
        ...(user.tenantId ? { tenantId: user.tenantId } : {}),
      } as any,
      select: ['id', 'checkIn', 'funcionarioId', 'tenantId'],
    });

    // Sem turno ativo: regra não se aplica (check-in não foi feito)
    if (!turno) return true;

    // Verifica se passou de 8 horas desde o check-in
    if (isEmployeeSessionExpired(turno.checkIn)) {
      const expiresAt = getEmployeeSessionExpiresAt(turno.checkIn);
      this.logger.warn(
        `⏰ Turno encerrado automaticamente após 8h | funcionarioId=${user.id} | cargo=${user.cargo} | tenantId=${user.tenantId} | checkIn=${turno.checkIn.toISOString()} | expiresAt=${expiresAt.toISOString()}`,
      );
      // Checkout automático do turno — funcionário continua logado no sistema
      const checkOutTime = new Date();
      const horasTrabalhadas = Math.round(
        (checkOutTime.getTime() - turno.checkIn.getTime()) / 60000,
      );
      await this.turnoRepository.update(turno.id, {
        checkOut: checkOutTime,
        horasTrabalhadas,
        ativo: false,
      });
    }

    return true;
  }
}
