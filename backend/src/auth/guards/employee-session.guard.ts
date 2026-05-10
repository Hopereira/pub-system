import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, IsNull } from 'typeorm';
import { TurnoFuncionario } from '../../modulos/turno/entities/turno-funcionario.entity';
import {
  isOperationalCargo,
  isEmployeeSessionExpired,
  getEmployeeSessionExpiresAt,
  SESSION_EXPIRED_CODE,
} from '../helpers/employee-session.helper';

/**
 * EmployeeSessionGuard
 *
 * Aplica a política de sessão operacional de 8 horas:
 * - Só bloqueia cargos operacionais (CAIXA, GARCOM, COZINHEIRO, COZINHA, BARTENDER)
 * - Só bloqueia se houver turno ativo com checkIn há mais de 8 horas
 * - ADMIN, GERENTE, SUPER_ADMIN sempre passam
 * - Funcionário sem turno ativo passa (regra só conta após check-in)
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
        `🔒 Sessão operacional expirada | funcionarioId=${user.id} | cargo=${user.cargo} | tenantId=${user.tenantId} | checkIn=${turno.checkIn.toISOString()} | expiresAt=${expiresAt.toISOString()}`,
      );
      throw new UnauthorizedException({
        statusCode: 401,
        message: 'Sessão expirada. Faça login novamente.',
        code: SESSION_EXPIRED_CODE,
      });
    }

    return true;
  }
}
