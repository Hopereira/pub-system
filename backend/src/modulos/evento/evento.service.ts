// Caminho: backend/src/modulos/evento/evento.service.ts
import { Injectable, NotFoundException, Logger, Optional, Inject, Scope } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import { CreateEventoDto } from './dto/create-evento.dto';
import { UpdateEventoDto } from './dto/update-evento.dto';
import { Evento } from './entities/evento.entity';
import { PaginaEvento } from '../pagina-evento/entities/pagina-evento.entity';
import { GcsStorageService } from '../../shared/storage/gcs-storage.service';
import { Express } from 'express';
import { EventoRepository } from './evento.repository';
import { PaginaEventoRepository } from '../pagina-evento/pagina-evento.repository';
import { PlanFeaturesService } from '../../common/tenant/services/plan-features.service';
import { TenantContextService } from '../../common/tenant/tenant-context.service';
import { TenantResolverService } from '../../common/tenant/tenant-resolver.service';

@Injectable({ scope: Scope.REQUEST })
export class EventoService {
  private readonly logger = new Logger(EventoService.name);

  constructor(
    private readonly eventoRepository: EventoRepository,
    private readonly paginaEventoRepository: PaginaEventoRepository,
    private readonly storageService: GcsStorageService,
    @Optional() private readonly planFeaturesService?: PlanFeaturesService,
    @Optional() private readonly tenantContext?: TenantContextService,
    @Optional() @Inject(REQUEST) private readonly request?: any,
    @Optional() private readonly tenantResolver?: TenantResolverService,
  ) {}

  async create(createEventoDto: CreateEventoDto): Promise<Evento> {
    // Verificar limite do plano
    const tenantId = this.tenantContext?.getTenantIdOrNull?.() ?? null;
    if (tenantId && this.planFeaturesService) {
      const currentCount = await this.eventoRepository.count();
      await this.planFeaturesService.requireLimitForTenant(tenantId, 'maxEventos', currentCount);
    }

    const { paginaEventoId, ...restoDoDto } = createEventoDto;

    let paginaEvento: PaginaEvento | null = null;
    if (paginaEventoId) {
      paginaEvento = await this.paginaEventoRepository.findOne({
        where: { id: paginaEventoId },
      });
      if (!paginaEvento) {
        throw new NotFoundException(
          `Página de Evento com ID "${paginaEventoId}" não encontrada.`,
        );
      }
    }

    const evento = this.eventoRepository.create({
      ...restoDoDto,
      paginaEvento,
    });
    return this.eventoRepository.save(evento);
  }

  findAll(): Promise<Evento[]> {
    return this.eventoRepository.find({
      relations: ['paginaEvento'],
      order: { dataEvento: 'DESC' } as any,
    });
  }

  private async resolveTenantId(): Promise<string | null> {
    let tenantId: string | null =
      this.request?.tenant?.id ||
      this.request?.user?.tenantId ||
      this.tenantContext?.getTenantIdOrNull?.() ||
      null;
    if (!tenantId && this.tenantResolver) {
      const headerValue = this.request?.headers?.['x-tenant-id'];
      if (headerValue) {
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(headerValue);
        try {
          const resolved = isUuid
            ? await this.tenantResolver.resolveById(headerValue)
            : await this.tenantResolver.resolveBySlug(headerValue);
          tenantId = resolved?.id ?? null;
        } catch {
          this.logger.warn(`⚠️ [PUBLIC] Slug "${headerValue}" não encontrado`);
        }
      }
    }
    return tenantId;
  }

  async findAllPublic(): Promise<Evento[]> {
    const tenantId = await this.resolveTenantId();
    if (!tenantId) {
      this.logger.warn('⚠️ [PUBLIC] Eventos solicitados sem tenant — retornando vazio');
      return [];
    }
    return this.eventoRepository.rawRepository.find({
      where: { tenantId, ativo: true } as any,
      relations: ['paginaEvento'],
      order: { dataEvento: 'ASC' },
    });
  }

  async findOne(id: string): Promise<Evento> {
    const tenantId = await this.resolveTenantId();
    const evento = tenantId
      ? await this.eventoRepository.rawRepository.findOne({
          where: { id, tenantId } as any,
          relations: ['paginaEvento'],
        })
      : null;
    if (!evento) {
      throw new NotFoundException(`Evento com ID "${id}" não encontrado.`);
    }
    return evento;
  }

  /**
   * Busca evento por UUID sem filtro de tenant.
   * Usado exclusivamente por endpoints públicos de QR code (/entrada/[id]).
   * Seguro pois UUID é globalmente único e o endpoint é @Public.
   */
  async findPublicOne(id: string): Promise<Evento | null> {
    return this.eventoRepository.rawRepository.findOne({
      where: { id } as any,
      relations: ['paginaEvento'],
    });
  }

  async update(id: string, updateEventoDto: UpdateEventoDto): Promise<Evento> {
    const { paginaEventoId, ...restoDoDto } = updateEventoDto;

    const evento = await this.eventoRepository.preload({
      id: id,
      ...restoDoDto,
    });
    if (!evento) {
      throw new NotFoundException(`Evento com ID "${id}" não encontrado.`);
    }

    if (updateEventoDto.hasOwnProperty('paginaEventoId')) {
      if (paginaEventoId) {
        const paginaEvento = await this.paginaEventoRepository.findOne({
          where: { id: paginaEventoId },
        });
        if (!paginaEvento) {
          throw new NotFoundException(
            `Página de Evento com ID "${paginaEventoId}" não encontrada.`,
          );
        }
        evento.paginaEvento = paginaEvento;
      } else {
        evento.paginaEvento = null;
      }
    }

    return this.eventoRepository.save(evento);
  }

  async uploadImagem(id: string, file: Express.Multer.File): Promise<Evento> {
    const evento = await this.findOne(id);

    if (evento.urlImagem) {
      try {
        await this.storageService.deleteFile(evento.urlImagem);
        this.logger.log(`Imagem antiga do evento ${id} apagada do GCS.`);
      } catch (error) {
        this.logger.error(
          `Falha ao apagar a imagem antiga do GCS: ${evento.urlImagem}`,
          error,
        );
      }
    }

    const novaUrl = await this.storageService.uploadFile(file, 'eventos');
    evento.urlImagem = novaUrl;
    return this.eventoRepository.save(evento);
  }

  async remove(id: string): Promise<void> {
    const evento = await this.findOne(id);
    await this.eventoRepository.remove(evento);
  }
}
