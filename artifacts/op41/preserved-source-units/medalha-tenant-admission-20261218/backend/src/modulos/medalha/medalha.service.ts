import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { TenantRecoveryMaintenanceCoordinator } from '../tenant-recovery/tenant-recovery-maintenance-coordinator';
import { Funcionario } from '../funcionario/entities/funcionario.entity';
import { Cargo } from '../funcionario/enums/cargo.enum';
import { Medalha } from './entities/medalha.entity';
import { MedalhaGarcom } from './entities/medalha-garcom.entity';
import { ItemPedido } from '../pedido/entities/item-pedido.entity';
import { PedidoStatus } from '../pedido/enums/pedido-status.enum';
import { TipoMedalha } from './enums/tipo-medalha.enum';

type MedalhaStats = {
  totalEntregas: number;
  entregasHoje: number;
  entregasRapidas: number;
};

type MedalhaAward = Pick<Medalha, 'id' | 'tipo' | 'nome' | 'icone' | 'nivel'>;

const TENANT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

@Injectable()
export class MedalhaService {
  private readonly logger = new Logger(MedalhaService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly maintenanceCoordinator: TenantRecoveryMaintenanceCoordinator,
  ) {}

  async getMedalhasGarcom(tenantId: string, garcomId: string) {
    return this.withTenantTransaction(tenantId, async (manager) => {
      const medalhas = await manager.getRepository(MedalhaGarcom).find({
        where: { tenantId, funcionarioId: garcomId },
        relations: ['medalha'],
        order: { conquistadaEm: 'DESC' },
      });

      return medalhas.map((mg) => ({
        id: mg.medalha.id,
        tipo: mg.medalha.tipo,
        nome: mg.medalha.nome,
        descricao: mg.medalha.descricao,
        icone: mg.medalha.icone,
        nivel: mg.medalha.nivel,
        conquistadaEm: mg.conquistadaEm,
        metadata: mg.metadata,
      }));
    });
  }

  async getProgressoMedalhas(tenantId: string, garcomId: string) {
    return this.withTenantTransaction(tenantId, async (manager) => {
      const medalhaRepository = manager.getRepository(Medalha);
      const medalhasGarcomRepository = manager.getRepository(MedalhaGarcom);
      const todasMedalhas = await medalhaRepository.find({
        where: { tenantId, ativo: true },
        order: { tipo: 'ASC', nivel: 'ASC' },
      });
      const conquistadas = await medalhasGarcomRepository.find({
        where: { tenantId, funcionarioId: garcomId },
      });
      const conquistadasIds = new Set(conquistadas.map((mg) => mg.medalhaId));
      const stats = await this.calcularEstatisticas(manager, tenantId, garcomId);
      const progressos = todasMedalhas
        .filter((medalha) => !conquistadasIds.has(medalha.id))
        .map((medalha) => {
          const progresso = this.calcularProgresso(medalha, stats);
          return {
            medalha: {
              id: medalha.id,
              tipo: medalha.tipo,
              nome: medalha.nome,
              descricao: medalha.descricao,
              icone: medalha.icone,
              nivel: medalha.nivel,
            },
            progresso: progresso.percentual,
            valorAtual: progresso.valorAtual,
            valorNecessario: progresso.valorNecessario,
            faltam: progresso.faltam,
          };
        })
        .sort((a, b) => b.progresso - a.progresso);

      return {
        medalhasConquistadas: conquistadas.length,
        totalMedalhas: todasMedalhas.length,
        proximasConquistas: progressos.slice(0, 5),
      };
    });
  }

  async verificarNovasMedalhas(tenantId: string, garcomId: string): Promise<MedalhaAward[]> {
    return this.withTenantWriteAdmission(tenantId, (manager) =>
      this.verificarNovasMedalhasComManager(manager, tenantId, garcomId),
    );
  }

  /** Cron entry point: one admission lease and one tenant-scoped transaction per tenant. */
  async verificarNovasMedalhasTenant(tenantId: string): Promise<Array<{ garcomId: string; nome: string; medalhas: MedalhaAward[] }>> {
    return this.withTenantWriteAdmission(tenantId, async (manager) => {
      const garcons = await manager.getRepository(Funcionario).find({
        where: { tenantId, cargo: Cargo.GARCOM },
        select: ['id', 'nome', 'tenantId'],
        order: { id: 'ASC' },
      });
      const resultado: Array<{ garcomId: string; nome: string; medalhas: MedalhaAward[] }> = [];
      for (const garcom of garcons) {
        const medalhas = await this.verificarNovasMedalhasComManager(manager, tenantId, garcom.id);
        resultado.push({ garcomId: garcom.id, nome: garcom.nome, medalhas });
      }
      return resultado;
    });
  }

  private async verificarNovasMedalhasComManager(
    manager: EntityManager,
    tenantId: string,
    garcomId: string,
  ): Promise<MedalhaAward[]> {
    this.logger.log(`🔍 Verificando novas medalhas para ${garcomId}`);
    const stats = await this.calcularEstatisticas(manager, tenantId, garcomId);
    const medalhaRepository = manager.getRepository(Medalha);
    const medalhasGarcomRepository = manager.getRepository(MedalhaGarcom);
    const medalhas = await medalhaRepository.find({ where: { tenantId, ativo: true } });
    const existentes = await medalhasGarcomRepository.find({ where: { tenantId, funcionarioId: garcomId } });
    const conquistadasIds = new Set(existentes.map((mg) => mg.medalhaId));
    const novas: MedalhaAward[] = [];

    for (const medalha of medalhas) {
      if (conquistadasIds.has(medalha.id) || !this.verificarRequisitos(medalha, stats)) continue;
      await medalhasGarcomRepository.save({
        tenantId,
        funcionarioId: garcomId,
        medalhaId: medalha.id,
        metadata: {
          valorAtingido: this.getValorAtingido(medalha, stats),
          periodo: new Date().toISOString().split('T')[0],
        },
      });
      novas.push({ id: medalha.id, tipo: medalha.tipo, nome: medalha.nome, icone: medalha.icone, nivel: medalha.nivel });
      conquistadasIds.add(medalha.id);
      this.logger.log(`🏆 Nova medalha conquistada! ${medalha.nome} por ${garcomId}`);
    }
    return novas;
  }

  private async calcularEstatisticas(manager: EntityManager, tenantId: string, garcomId: string): Promise<MedalhaStats> {
    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    const itens = await manager.getRepository(ItemPedido).find({
      where: { tenantId, status: PedidoStatus.ENTREGUE, garcomEntregaId: garcomId },
      order: { entregueEm: 'ASC' },
    });
    return {
      totalEntregas: itens.length,
      entregasHoje: itens.filter((item) => item.entregueEm && new Date(item.entregueEm) >= hoje).length,
      entregasRapidas: itens.filter((item) => item.tempoReacaoMinutos !== null && item.tempoReacaoMinutos < 2).length,
    };
  }

  private async withTenantTransaction<T>(tenantId: string, work: (manager: EntityManager) => Promise<T>): Promise<T> {
    const normalizedTenantId = this.requireTenantId(tenantId);
    return this.dataSource.transaction(async (manager) => {
      await manager.query("SELECT set_config('app.current_tenant_id', $1, true)", [normalizedTenantId]);
      return work(manager);
    });
  }

  private async withTenantWriteAdmission<T>(tenantId: string, work: (manager: EntityManager) => Promise<T>): Promise<T> {
    const normalizedTenantId = this.requireTenantId(tenantId);
    const admission = await this.maintenanceCoordinator.acquireWriteAdmission(normalizedTenantId);
    try {
      return await this.withTenantTransaction(normalizedTenantId, work);
    } finally {
      await admission.release();
    }
  }

  private requireTenantId(tenantId: string): string {
    if (typeof tenantId !== 'string' || !TENANT_UUID.test(tenantId)) {
      throw new ForbiddenException('Tenant não identificado para operação de medalhas.');
    }
    return tenantId.toLowerCase();
  }

  private calcularProgresso(medalha: Medalha, stats: MedalhaStats) {
    const req = medalha.requisitos;
    switch (medalha.tipo) {
      case TipoMedalha.VELOCISTA:
        return { percentual: Math.min(100, (stats.entregasRapidas / req.entregasRapidas) * 100), valorAtual: stats.entregasRapidas, valorNecessario: req.entregasRapidas, faltam: Math.max(0, req.entregasRapidas - stats.entregasRapidas) };
      case TipoMedalha.MARATONISTA:
        return { percentual: Math.min(100, (stats.entregasHoje / req.entregasPorDia) * 100), valorAtual: stats.entregasHoje, valorNecessario: req.entregasPorDia, faltam: Math.max(0, req.entregasPorDia - stats.entregasHoje) };
      case TipoMedalha.ROOKIE:
        return { percentual: stats.totalEntregas > 0 ? 100 : 0, valorAtual: stats.totalEntregas, valorNecessario: 1, faltam: stats.totalEntregas > 0 ? 0 : 1 };
      default:
        return { percentual: 0, valorAtual: 0, valorNecessario: 1, faltam: 1 };
    }
  }

  private verificarRequisitos(medalha: Medalha, stats: MedalhaStats): boolean {
    const req = medalha.requisitos;
    switch (medalha.tipo) {
      case TipoMedalha.VELOCISTA: return stats.entregasRapidas >= req.entregasRapidas;
      case TipoMedalha.MARATONISTA: return stats.entregasHoje >= req.entregasPorDia;
      case TipoMedalha.ROOKIE: return stats.totalEntregas >= 1;
      default: return false;
    }
  }

  private getValorAtingido(medalha: Medalha, stats: MedalhaStats): number {
    switch (medalha.tipo) {
      case TipoMedalha.VELOCISTA: return stats.entregasRapidas;
      case TipoMedalha.MARATONISTA: return stats.entregasHoje;
      case TipoMedalha.ROOKIE: return 1;
      default: return 0;
    }
  }
}
