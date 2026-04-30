// Caminho: backend/src/modulos/pagina-evento/pagina-evento.service.ts

import { Injectable, NotFoundException, Inject, Optional, Scope, Logger } from '@nestjs/common';
import { REQUEST } from '@nestjs/core';
import { CreatePaginaEventoDto } from './dto/create-pagina-evento.dto';
import { UpdatePaginaEventoDto } from './dto/update-pagina-evento.dto';
import { PaginaEvento } from './entities/pagina-evento.entity';
import { GcsStorageService } from 'src/shared/storage/gcs-storage.service';
import { PaginaEventoRepository } from './pagina-evento.repository';
import { TenantContextService } from '../../common/tenant/tenant-context.service';

@Injectable({ scope: Scope.REQUEST })
export class PaginaEventoService {
  private readonly logger = new Logger(PaginaEventoService.name);

  constructor(
    private readonly paginaEventoRepository: PaginaEventoRepository,
    private readonly gcsStorageService: GcsStorageService,
    @Optional() private readonly tenantContext: TenantContextService,
    @Optional() @Inject(REQUEST) private readonly request?: any,
  ) {}

  // --- Criar (Create) ---
  create(createPaginaEventoDto: CreatePaginaEventoDto): Promise<PaginaEvento> {
    const paginaEvento = this.paginaEventoRepository.create(
      createPaginaEventoDto,
    );
    return this.paginaEventoRepository.save(paginaEvento);
  }

  // --- Resolução segura de tenantId (sem lançar exceção) ---
  private getTenantIdSafe(): string | null {
    return (
      this.request?.tenant?.id ||
      this.request?.user?.tenantId ||
      this.tenantContext?.getTenantIdOrNull?.() ||
      null
    );
  }

  // --- Ler Todos (Read All) ---
  async findAll(): Promise<PaginaEvento[]> {
    const tenantId = this.getTenantIdSafe();
    if (!tenantId) {
      this.logger.warn('⚠️ [PaginaEvento] findAll sem tenant — retornando vazio');
      return [];
    }
    return this.paginaEventoRepository.rawRepository.find({
      where: { tenantId } as any,
      order: { criadoEm: 'DESC' },
    });
  }

  // --- Ler Um (Read One) ---
  async findOne(id: string): Promise<PaginaEvento> {
    const tenantId = this.getTenantIdSafe();
    const where: any = tenantId ? { id, tenantId } : { id };
    const paginaEvento = await this.paginaEventoRepository.rawRepository.findOne({ where });
    if (!paginaEvento) {
      throw new NotFoundException(
        `Página de Evento com ID "${id}" não encontrada.`,
      );
    }
    return paginaEvento;
  }

  // --- Atualizar (Update) ---
  async update(
    id: string,
    updatePaginaEventoDto: UpdatePaginaEventoDto,
  ): Promise<PaginaEvento> {
    const paginaEvento = await this.paginaEventoRepository.preload({
      id,
      ...updatePaginaEventoDto,
    });
    if (!paginaEvento) {
      throw new NotFoundException(
        `Página de Evento com ID "${id}" não encontrada.`,
      );
    }
    return this.paginaEventoRepository.save(paginaEvento);
  }

  // --- Apagar (Remove) ---
  async remove(id: string): Promise<void> {
    const paginaEvento = await this.findOne(id);
    if (paginaEvento.urlImagem) {
      await this.gcsStorageService.deleteFile(paginaEvento.urlImagem);
    }
    await this.paginaEventoRepository.remove(paginaEvento);
  }

  // --- Upload de Mídia ---
  async uploadMedia(
    id: string,
    file: Express.Multer.File,
  ): Promise<PaginaEvento> {
    const paginaEvento = await this.findOne(id);

    if (paginaEvento.urlImagem) {
      await this.gcsStorageService.deleteFile(paginaEvento.urlImagem);
    }

    const publicUrl = await this.gcsStorageService.uploadFile(file);

    paginaEvento.urlImagem = publicUrl;
    return this.paginaEventoRepository.save(paginaEvento);
  }

  // --- NOVO MÉTODO ADICIONADO ---
  /**
   * Encontra a primeira página de evento que está marcada como "ativa".
   * Retorna nulo se nenhuma for encontrada.
   */
  async findAtiva(): Promise<PaginaEvento | null> {
    return this.paginaEventoRepository.findOne({ where: { ativa: true } as any });
  }

  /**
   * Busca uma página de evento por ID SEM filtro de tenant.
   * Usado em rotas públicas (QR Code) onde não há contexto de tenant.
   */
  async findOnePublic(id: string): Promise<PaginaEvento> {
    const paginaEvento = await this.paginaEventoRepository.rawRepository.findOne({
      where: { id },
    });
    if (!paginaEvento) {
      throw new NotFoundException(
        `Página de Evento com ID "${id}" não encontrada.`,
      );
    }
    return paginaEvento;
  }
}
