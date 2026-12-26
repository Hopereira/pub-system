import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MedalhaService } from './medalha.service';
import { Tenant } from '../../common/tenant/entities/tenant.entity';

@Injectable()
export class MedalhaScheduler {
  private readonly logger = new Logger(MedalhaScheduler.name);
  private errosConsecutivos = 0;
  private readonly MAX_ERROS_LOG = 3;

  constructor(
    @InjectRepository(Tenant)
    private readonly tenantRepository: Repository<Tenant>,
    private readonly medalhaService: MedalhaService,
  ) {}

  @Cron(CronExpression.EVERY_5_MINUTES)
  async verificarMedalhasGarcons() {
    try {
      const tenants = await this.tenantRepository.find({
        where: { status: 'ATIVO' as any },
        select: ['id'],
        order: { id: 'ASC' },
      });

      let totalGarcons = 0;
      let totalNovasMedalhas = 0;
      for (const tenant of tenants) {
        try {
          // One deterministic tenant admission/transaction at a time. A maintenance
          // fence rejects this tenant's batch before any medal write is attempted.
          const resultados = await this.medalhaService.verificarNovasMedalhasTenant(tenant.id);
          totalGarcons += resultados.length;
          for (const resultado of resultados) {
            if (resultado.medalhas.length > 0) {
              totalNovasMedalhas += resultado.medalhas.length;
              this.logger.log(`🏆 ${resultado.nome} conquistou ${resultado.medalhas.length} nova(s) medalha(s)!`);
            }
          }
        } catch (error) {
          this.logger.warn(`⚠️ Erro ao verificar medalhas do tenant ${tenant.id}; lote isolado abortado.`);
        }
      }

      if (this.errosConsecutivos > 0) {
        this.logger.log('✅ Conexão com banco restaurada');
        this.errosConsecutivos = 0;
      }
      if (totalGarcons > 0) this.logger.debug(`📋 Verificados ${totalGarcons} garçons em ${tenants.length} tenants`);
      if (totalNovasMedalhas > 0) this.logger.log(`✅ Verificação concluída: ${totalNovasMedalhas} nova(s) medalha(s) conquistada(s)`);
    } catch (error) {
      this.errosConsecutivos++;
      if (this.errosConsecutivos <= this.MAX_ERROS_LOG) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        if (errorMessage.includes('EAI_AGAIN') || errorMessage.includes('ECONNRESET') || errorMessage.includes('terminated unexpectedly')) {
          this.logger.warn(`⚠️ Erro de conexão com banco (tentativa ${this.errosConsecutivos}/${this.MAX_ERROS_LOG})`);
        } else {
          this.logger.error(`❌ Erro na verificação de medalhas: ${errorMessage}`);
        }
      } else if (this.errosConsecutivos === this.MAX_ERROS_LOG + 1) {
        this.logger.warn('⚠️ Suprimindo logs de erro até conexão ser restaurada...');
      }
    }
  }

  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT)
  async resetarMedalhasDiarias() {
    this.logger.log('🌙 Resetando medalhas diárias (MVP do Dia)...');
    // TODO: Implementar lógica de reset quando necessário
  }
}
