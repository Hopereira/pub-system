import {
  Injectable,
  BadRequestException,
  NotFoundException,
  Logger,
  Scope,
} from '@nestjs/common';
import { IsNull, Between } from 'typeorm';
import { TurnoFuncionario } from './entities/turno-funcionario.entity';
import { Funcionario } from '../funcionario/entities/funcionario.entity';
import { FuncionarioStatus } from '../funcionario/enums/funcionario-status.enum';
import { CheckInDto } from './dto/check-in.dto';
import { CheckOutDto } from './dto/check-out.dto';
import {
  TurnoResponseDto,
  FuncionarioAtivoDto,
  EstatisticasTurnoDto,
} from './dto/turno-response.dto';
import { TurnoGateway } from './turno.gateway';
import { FuncionarioRepository } from '../funcionario/funcionario.repository';
import { TurnoRepository } from './turno.repository';
import {
  isOperationalCargo,
  isEmployeeSessionExpired,
  getEmployeeSessionExpiresAt,
  OPERATIONAL_SESSION_DURATION_MS,
} from '../../auth/helpers/employee-session.helper';

@Injectable({ scope: Scope.REQUEST })
export class TurnoService {
  private readonly logger = new Logger(TurnoService.name);

  constructor(
    private turnoRepository: TurnoRepository,
    private funcionarioRepository: FuncionarioRepository,
    private readonly turnoGateway: TurnoGateway,
  ) {}

  async checkIn(checkInDto: CheckInDto): Promise<TurnoResponseDto> {
    const { funcionarioId, eventoId } = checkInDto;

    this.logger.log(`🔍 Check-in solicitado | funcionarioId do JWT: ${funcionarioId}`);

    // Usa rawRepository para ignorar filtro de tenant e debugar
    const funcionarioRaw = await this.funcionarioRepository.rawRepository.findOne({
      where: { id: funcionarioId },
    });
    
    this.logger.log(`🔍 Funcionário (rawRepository): ${funcionarioRaw ? `${funcionarioRaw.nome} (tenantId: ${funcionarioRaw.tenantId})` : 'NÃO EXISTE NO BANCO'}`);

    // Verifica se funcionário existe com filtro de tenant
    let funcionario = await this.funcionarioRepository.findOne({
      where: { id: funcionarioId },
    });

    this.logger.log(`🔍 Funcionário (com filtro tenant): ${funcionario ? `${funcionario.nome} (${funcionario.id})` : 'NÃO ENCONTRADO'}`);

    if (!funcionario) {
      // Se existe no raw mas não com filtro, problema é de tenant
      if (funcionarioRaw) {
        // Se tenantId é null, pode ser um funcionário órfão duplicado
        if (funcionarioRaw.tenantId === null) {
          const currentTenantId = this.funcionarioRepository.getCurrentTenantId();
          this.logger.warn(`⚠️ Funcionário ${funcionarioRaw.nome} tem tenantId nulo.`);
          
          // Verifica se já existe funcionário com mesmo email no tenant atual
          const funcionarioExistente = await this.funcionarioRepository.findOne({
            where: { email: funcionarioRaw.email },
          });
          
          if (funcionarioExistente) {
            // Já existe funcionário correto! Use ele ao invés de tentar corrigir o órfão
            this.logger.log(`✅ Encontrado funcionário correto com mesmo email: ${funcionarioExistente.id}`);
            funcionario = funcionarioExistente;
          } else {
            // Não existe duplicado, podemos corrigir o tenantId
            this.logger.warn(`🔧 Corrigindo tenantId para: ${currentTenantId}`);
            
            try {
              await this.funcionarioRepository.rawRepository.update(
                { id: funcionarioId },
                { tenantId: currentTenantId }
              );
              
              // Busca novamente com o tenant corrigido
              const funcionarioCorrigido = await this.funcionarioRepository.findOne({
                where: { id: funcionarioId },
              });
              
              if (funcionarioCorrigido) {
                this.logger.log(`✅ TenantId do funcionário corrigido com sucesso!`);
                funcionario = funcionarioCorrigido;
              }
            } catch (error) {
              this.logger.error(`❌ Erro ao corrigir tenantId: ${error.message}`);
              throw new NotFoundException('Funcionário não encontrado. Por favor, faça login novamente.');
            }
          }
        }
        
        if (!funcionario) {
          this.logger.error(`❌ Funcionário existe mas com tenant diferente! TenantId do funcionário: ${funcionarioRaw.tenantId}`);
          throw new NotFoundException(`Funcionário não pertence a este tenant. TenantId esperado vs atual: ${funcionarioRaw.tenantId}`);
        }
      } else {
        this.logger.error(`❌ Funcionário com ID "${funcionarioId}" não encontrado no banco`);
        throw new NotFoundException('Funcionário não encontrado');
      }
    }

    // Executa o check-in com o funcionário encontrado
    return this.executeCheckIn(funcionario, checkInDto);
  }

  /**
   * Executa o check-in após validações do funcionário
   */
  private async executeCheckIn(funcionario: Funcionario, checkInDto: CheckInDto): Promise<TurnoResponseDto> {
    const { funcionarioId, eventoId } = checkInDto;

    // Verifica se já existe check-in ativo
    const turnoAtivo = await this.turnoRepository.findOne({
      where: {
        funcionarioId: funcionario.id,
        ativo: true,
        checkOut: IsNull(),
      },
    });

    if (turnoAtivo) {
      throw new BadRequestException(
        'Funcionário já possui um check-in ativo. Faça check-out primeiro.',
      );
    }

    // Cria novo turno com tenant_id do funcionário
    const turno = this.turnoRepository.create({
      funcionarioId: funcionario.id,
      eventoId,
      checkIn: new Date(),
      ativo: true,
      tenantId: funcionario.tenantId, // Multi-tenancy: herda tenant do funcionário
    });

    const turnoSalvo = await this.turnoRepository.save(turno);

    // Atualiza status do funcionário para ATIVO
    funcionario.status = FuncionarioStatus.ATIVO;
    await this.funcionarioRepository.save(funcionario);

    this.logger.log(
      `✅ Check-in realizado | Funcionário: ${funcionario.nome} | Status: ATIVO | ${new Date().toLocaleTimeString('pt-BR')}`,
    );

    // Emite evento WebSocket para atualização em tempo real
    this.turnoGateway.emitCheckIn({
      ...turnoSalvo,
      funcionario: {
        id: funcionario.id,
        nome: funcionario.nome,
        cargo: funcionario.cargo,
      },
    }, funcionario.tenantId);
    this.turnoGateway.emitFuncionariosAtualizados(funcionario.tenantId);

    return turnoSalvo;
  }

  async checkOut(checkOutDto: CheckOutDto): Promise<TurnoResponseDto> {
    const { funcionarioId } = checkOutDto;

    // Busca turno ativo
    const turno = await this.turnoRepository.findOne({
      where: {
        funcionarioId,
        ativo: true,
        checkOut: IsNull(),
      },
      relations: ['funcionario'],
    });

    if (!turno) {
      throw new BadRequestException(
        'Nenhum check-in ativo encontrado para este funcionário',
      );
    }

    // Calcula horas trabalhadas
    const checkOutTime = new Date();
    const horasTrabalhadas = Math.round(
      (checkOutTime.getTime() - turno.checkIn.getTime()) / 60000,
    ); // minutos

    // Atualiza turno
    turno.checkOut = checkOutTime;
    turno.horasTrabalhadas = horasTrabalhadas;
    turno.ativo = false;

    const turnoAtualizado = await this.turnoRepository.save(turno);

    // Atualiza status do funcionário para INATIVO
    turno.funcionario.status = FuncionarioStatus.INATIVO;
    await this.funcionarioRepository.save(turno.funcionario);

    this.logger.log(
      `⏹️ Check-out realizado | Funcionário: ${turno.funcionario.nome} | Status: INATIVO | Tempo: ${this.formatarTempo(horasTrabalhadas)}`,
    );

    // Emite evento WebSocket para atualização em tempo real
    this.turnoGateway.emitCheckOut({
      ...turnoAtualizado,
      funcionario: {
        id: turno.funcionario.id,
        nome: turno.funcionario.nome,
        cargo: turno.funcionario.cargo,
      },
    }, turno.funcionario.tenantId);
    this.turnoGateway.emitFuncionariosAtualizados(turno.funcionario.tenantId);

    return turnoAtualizado;
  }

  async getFuncionariosAtivos(): Promise<FuncionarioAtivoDto[]> {
    const turnosAtivos = await this.turnoRepository.find({
      where: {
        ativo: true,
        checkOut: IsNull(),
      },
      relations: ['funcionario', 'evento'],
      order: {
        checkIn: 'ASC',
      },
    });

    return turnosAtivos.map((turno) => {
      const tempoTrabalhado = Math.round(
        (new Date().getTime() - turno.checkIn.getTime()) / 60000,
      );

      return {
        id: turno.funcionario.id,
        nome: turno.funcionario.nome,
        email: turno.funcionario.email,
        cargo: turno.funcionario.cargo,
        checkIn: turno.checkIn,
        tempoTrabalhado,
        evento: turno.evento
          ? {
              id: turno.evento.id,
              nome: turno.evento.titulo,
            }
          : undefined,
      };
    });
  }

  async getTurnosFuncionario(
    funcionarioId: string,
    dataInicio?: Date,
    dataFim?: Date,
  ): Promise<TurnoResponseDto[]> {
    const where: any = { funcionarioId };

    if (dataInicio && dataFim) {
      where.checkIn = Between(dataInicio, dataFim);
    }

    const turnos = await this.turnoRepository.find({
      where,
      order: {
        checkIn: 'DESC',
      },
    });

    return turnos;
  }

  async getEstatisticasFuncionario(
    funcionarioId: string,
    dataInicio?: Date,
    dataFim?: Date,
  ): Promise<EstatisticasTurnoDto> {
    const turnos = await this.getTurnosFuncionario(
      funcionarioId,
      dataInicio,
      dataFim,
    );

    const turnosFinalizados = turnos.filter((t) => t.horasTrabalhadas);

    if (turnosFinalizados.length === 0) {
      return {
        totalTurnos: 0,
        horasTotais: 0,
        horasMedia: 0,
        turnoMaisLongo: 0,
        turnoMaisCurto: 0,
      };
    }

    const horasTotais = turnosFinalizados.reduce(
      (sum, t) => sum + (t.horasTrabalhadas || 0),
      0,
    );
    const horasMedia = Math.round(horasTotais / turnosFinalizados.length);
    const turnoMaisLongo = Math.max(
      ...turnosFinalizados.map((t) => t.horasTrabalhadas || 0),
    );
    const turnoMaisCurto = Math.min(
      ...turnosFinalizados.map((t) => t.horasTrabalhadas || 0),
    );

    return {
      totalTurnos: turnosFinalizados.length,
      horasTotais,
      horasMedia,
      turnoMaisLongo,
      turnoMaisCurto,
    };
  }

  // Método auxiliar para fechar turnos automaticamente após 12h
  async fecharTurnosExpirados(): Promise<void> {
    const dozeHorasAtras = new Date();
    dozeHorasAtras.setHours(dozeHorasAtras.getHours() - 12);

    const turnosExpirados = await this.turnoRepository.find({
      where: {
        ativo: true,
        checkOut: IsNull(),
      },
      relations: ['funcionario'],
    });

    const turnosParaFechar = turnosExpirados.filter(
      (t) => t.checkIn < dozeHorasAtras,
    );

    for (const turno of turnosParaFechar) {
      const horasTrabalhadas = Math.round(
        (new Date().getTime() - turno.checkIn.getTime()) / 60000,
      );

      turno.checkOut = new Date();
      turno.horasTrabalhadas = horasTrabalhadas;
      turno.ativo = false;

      await this.turnoRepository.save(turno);

      this.logger.warn(
        `⚠️ Turno fechado automaticamente (>12h) | Funcionário: ${turno.funcionario.nome}`,
      );
    }
  }

  /**
   * Busca o turno ativo de um funcionário específico
   * Só retorna turno se o funcionário também estiver com status ATIVO
   */
  async getTurnoAtivo(funcionarioId: string): Promise<TurnoFuncionario | null> {
    // Primeiro busca o funcionário para verificar o status atual
    const funcionario = await this.funcionarioRepository.findOne({
      where: { id: funcionarioId },
    });

    this.logger.log(
      `🔍 getTurnoAtivo | Funcionário: ${funcionario?.nome} | Status: ${funcionario?.status}`,
    );

    // Se funcionário não existe ou está INATIVO, não tem turno ativo
    if (!funcionario || funcionario.status !== FuncionarioStatus.ATIVO) {
      this.logger.log(
        `⛔ getTurnoAtivo | Funcionário INATIVO ou não encontrado - retornando null`,
      );
      return null;
    }

    // Só busca turno se funcionário estiver ATIVO
    const turno = await this.turnoRepository.findOne({
      where: {
        funcionarioId,
        ativo: true,
        checkOut: IsNull(),
      },
      relations: ['funcionario', 'evento'],
    });

    this.logger.log(
      `✅ getTurnoAtivo | Turno encontrado: ${turno ? 'SIM' : 'NÃO'}`,
    );

    return turno;
  }

  /**
   * Retorna o status operacional do próprio funcionário autenticado.
   * Usado pelo frontend para polling de revalidação de turno.
   * Seguro: usa ID do JWT, nunca parâmetro externo.
   */
  async getMeuStatus(userId: string, cargo: string): Promise<TurnoMeStatus> {
    if (!isOperationalCargo(cargo)) {
      return {
        hasActiveTurno: false,
        requiresCheckIn: false,
        reason: null,
        message: null,
        turnoId: null,
        checkedInAt: null,
        expiresAt: null,
        minutesRemaining: null,
      };
    }

    const turno = await this.turnoRepository.findOne({
      where: { funcionarioId: userId, ativo: true, checkOut: IsNull() } as any,
      select: ['id', 'checkIn', 'funcionarioId'],
    });

    if (!turno) {
      return {
        hasActiveTurno: false,
        requiresCheckIn: true,
        reason: 'NO_ACTIVE_TURNO',
        message: 'Nenhum turno ativo. Faça check-in para começar a trabalhar.',
        turnoId: null,
        checkedInAt: null,
        expiresAt: null,
        minutesRemaining: null,
      };
    }

    const expiresAt = getEmployeeSessionExpiresAt(turno.checkIn);
    const expired = isEmployeeSessionExpired(turno.checkIn);
    const minutesRemaining = expired
      ? 0
      : Math.floor((expiresAt.getTime() - Date.now()) / 60000);

    if (expired) {
      return {
        hasActiveTurno: false,
        requiresCheckIn: true,
        reason: 'TURNO_EXPIRED',
        message: 'Seu turno foi encerrado automaticamente por segurança. Faça check-in novamente para continuar.',
        turnoId: turno.id,
        checkedInAt: turno.checkIn.toISOString(),
        expiresAt: expiresAt.toISOString(),
        minutesRemaining: 0,
      };
    }

    return {
      hasActiveTurno: true,
      requiresCheckIn: false,
      reason: null,
      message: null,
      turnoId: turno.id,
      checkedInAt: turno.checkIn.toISOString(),
      expiresAt: expiresAt.toISOString(),
      minutesRemaining,
    };
  }

  private formatarTempo(minutos: number): string {
    const horas = Math.floor(minutos / 60);
    const mins = minutos % 60;
    return `${horas}h ${mins}min`;
  }
}

export interface TurnoMeStatus {
  hasActiveTurno: boolean;
  requiresCheckIn: boolean;
  reason: 'NO_ACTIVE_TURNO' | 'TURNO_EXPIRED' | null;
  message: string | null;
  turnoId: string | null;
  checkedInAt: string | null;
  expiresAt: string | null;
  minutesRemaining: number | null;
}
