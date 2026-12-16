import { ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { Medalha } from './entities/medalha.entity';
import { MedalhaGarcom } from './entities/medalha-garcom.entity';
import { ItemPedido } from '../pedido/entities/item-pedido.entity';
import { PedidoStatus } from '../pedido/enums/pedido-status.enum';
import { TipoMedalha } from './enums/tipo-medalha.enum';
import { NivelMedalha } from './enums/nivel-medalha.enum';
import { MedalhaRepository } from './medalha.repository';
import { MedalhaGarcomRepository } from './medalha-garcom.repository';
import { ItemPedidoRepository } from '../pedido/item-pedido.repository';
import { DataSource } from 'typeorm';
import { Funcionario } from '../funcionario/entities/funcionario.entity';

@Injectable()
export class MedalhaService {
  private readonly logger = new Logger(MedalhaService.name);

  constructor(
    private medalhaRepository: MedalhaRepository,
    private medalhaGarcomRepository: MedalhaGarcomRepository,
    private itemPedidoRepository: ItemPedidoRepository,
    private readonly dataSource: DataSource,
  ) {}

  async getMedalhasGarcom(garcomId: string) {
    this.logger.log(`🏅 Buscando medalhas do garçom ${garcomId}`);

    const medalhasConquistadas = await this.medalhaGarcomRepository.find({
      where: { funcionarioId: garcomId },
      relations: ['medalha'],
      order: { conquistadaEm: 'DESC' },
    });

    return medalhasConquistadas.map((mg) => ({
      id: mg.medalha.id,
      tipo: mg.medalha.tipo,
      nome: mg.medalha.nome,
      descricao: mg.medalha.descricao,
      icone: mg.medalha.icone,
      nivel: mg.medalha.nivel,
      conquistadaEm: mg.conquistadaEm,
      metadata: mg.metadata,
    }));
  }

  async getProgressoMedalhas(garcomId: string) {
    this.logger.log(`📊 Calculando progresso de medalhas para ${garcomId}`);

    // Buscar todas as medalhas disponíveis
    const todasMedalhas = await this.medalhaRepository.find({
      where: { ativo: true },
      order: { tipo: 'ASC', nivel: 'ASC' },
    });

    // Buscar medalhas já conquistadas
    const medalhasConquistadas = await this.medalhaGarcomRepository.find({
      where: { funcionarioId: garcomId },
      relations: ['medalha'],
    });

    const medalhasConquistadasIds = new Set(
      medalhasConquistadas.map((mg) => mg.medalhaId),
    );

    // Calcular estatísticas do garçom
    const stats = await this.calcularEstatisticas(garcomId);

    // Calcular progresso para cada medalha não conquistada
    const progressos = [];

    for (const medalha of todasMedalhas) {
      if (medalhasConquistadasIds.has(medalha.id)) {
        continue; // Já conquistou
      }

      const progresso = this.calcularProgresso(medalha, stats);
      progressos.push({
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
      });
    }

    // Ordenar por progresso (maior primeiro)
    progressos.sort((a, b) => b.progresso - a.progresso);

    return {
      medalhasConquistadas: medalhasConquistadas.length,
      totalMedalhas: todasMedalhas.length,
      proximasConquistas: progressos.slice(0, 5), // Top 5 mais próximas
    };
  }

  async verificarNovasMedalhas(garcomId: string, tenantId: string) {
    if (!tenantId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(tenantId)) {
      throw new ForbiddenException('Tenant válido obrigatório para verificar medalhas.');
    }

    const runner = this.dataSource.createQueryRunner();
    try {
      await runner.connect();
      await runner.startTransaction();
      // Bind the tenant to this exact connection and transaction. The table's
      // mapped name is medalhas_garcons (plural); avoid middleware pool state.
      await runner.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
      await runner.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`medalhas_garcons:${tenantId}:${garcomId}`]);

      const funcionarios = runner.manager.getRepository(Funcionario);
      const garcom = await funcionarios.findOne({ where: { id: garcomId, tenantId } });
      if (!garcom) throw new ForbiddenException('Garçom não pertence ao tenant informado.');

      const medalhas = runner.manager.getRepository(Medalha);
      const awards = runner.manager.getRepository(MedalhaGarcom);
      const itensRepo = runner.manager.getRepository(ItemPedido);
      const hoje = new Date();
      hoje.setHours(0, 0, 0, 0);
      const itens = await itensRepo.find({
        where: { tenantId, status: PedidoStatus.ENTREGUE, garcomEntregaId: garcomId },
        order: { entregueEm: 'ASC' },
      });
      const stats = {
        totalEntregas: itens.length,
        entregasHoje: itens.filter((item) => new Date(item.entregueEm) >= hoje).length,
        entregasRapidas: itens.filter((item) => item.tempoReacaoMinutos !== null && item.tempoReacaoMinutos < 2).length,
        itens,
      };
      const todasMedalhas = await medalhas.find({ where: { tenantId, ativo: true } });
      const medalhasConquistadas = await awards.find({ where: { tenantId, funcionarioId: garcomId } });
      const conquistadas = new Set(medalhasConquistadas.map((item) => item.medalhaId));
      const novasMedalhas = [];

      for (const medalha of todasMedalhas) {
        if (conquistadas.has(medalha.id) || !this.verificarRequisitos(medalha, stats)) continue;
        const existente = await awards.findOne({ where: { tenantId, funcionarioId: garcomId, medalhaId: medalha.id } });
        if (existente) continue;
        await awards.save({
          tenantId,
          funcionarioId: garcomId,
          medalhaId: medalha.id,
          metadata: {
            valorAtingido: this.getValorAtingido(medalha, stats),
            periodo: new Date().toISOString().split('T')[0],
          },
        });
        novasMedalhas.push({ id: medalha.id, tipo: medalha.tipo, nome: medalha.nome, icone: medalha.icone, nivel: medalha.nivel });
        this.logger.log(`🏆 Nova medalha conquistada! ${medalha.nome} por ${garcomId}`);
      }
      await runner.commitTransaction();
      return novasMedalhas;
    } catch (error) {
      if (runner.isTransactionActive) await runner.rollbackTransaction();
      throw error;
    } finally {
      await runner.release();
    }
  }

  private async calcularEstatisticas(garcomId: string) {
    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);

    const semanaAtras = new Date(hoje);
    semanaAtras.setDate(hoje.getDate() - 7);

    const mesAtras = new Date(hoje);
    mesAtras.setDate(hoje.getDate() - 30);

    // Buscar todos os itens entregues pelo garçom
    const itens = await this.itemPedidoRepository.find({
      where: {
        status: PedidoStatus.ENTREGUE,
        garcomEntregaId: garcomId,
      },
      order: { entregueEm: 'ASC' },
    });

    const itensHoje = itens.filter((i) => new Date(i.entregueEm) >= hoje);

    const itensRapidos = itens.filter(
      (i) => i.tempoReacaoMinutos !== null && i.tempoReacaoMinutos < 2,
    );

    return {
      totalEntregas: itens.length,
      entregasHoje: itensHoje.length,
      entregasRapidas: itensRapidos.length,
      itens,
    };
  }

  private calcularProgresso(medalha: Medalha, stats: any) {
    const req = medalha.requisitos;

    switch (medalha.tipo) {
      case TipoMedalha.VELOCISTA:
        return {
          percentual: Math.min(
            100,
            (stats.entregasRapidas / req.entregasRapidas) * 100,
          ),
          valorAtual: stats.entregasRapidas,
          valorNecessario: req.entregasRapidas,
          faltam: Math.max(0, req.entregasRapidas - stats.entregasRapidas),
        };

      case TipoMedalha.MARATONISTA:
        return {
          percentual: Math.min(
            100,
            (stats.entregasHoje / req.entregasPorDia) * 100,
          ),
          valorAtual: stats.entregasHoje,
          valorNecessario: req.entregasPorDia,
          faltam: Math.max(0, req.entregasPorDia - stats.entregasHoje),
        };

      case TipoMedalha.ROOKIE:
        return {
          percentual: stats.totalEntregas > 0 ? 100 : 0,
          valorAtual: stats.totalEntregas,
          valorNecessario: 1,
          faltam: stats.totalEntregas > 0 ? 0 : 1,
        };

      default:
        return {
          percentual: 0,
          valorAtual: 0,
          valorNecessario: 1,
          faltam: 1,
        };
    }
  }

  private verificarRequisitos(medalha: Medalha, stats: any): boolean {
    const req = medalha.requisitos;

    switch (medalha.tipo) {
      case TipoMedalha.VELOCISTA:
        return stats.entregasRapidas >= req.entregasRapidas;

      case TipoMedalha.MARATONISTA:
        return stats.entregasHoje >= req.entregasPorDia;

      case TipoMedalha.ROOKIE:
        return stats.totalEntregas >= 1;

      // TODO: Implementar PONTUAL, MVP, CONSISTENTE

      default:
        return false;
    }
  }

  private getValorAtingido(medalha: Medalha, stats: any): number {
    switch (medalha.tipo) {
      case TipoMedalha.VELOCISTA:
        return stats.entregasRapidas;
      case TipoMedalha.MARATONISTA:
        return stats.entregasHoje;
      case TipoMedalha.ROOKIE:
        return 1;
      default:
        return 0;
    }
  }
}
