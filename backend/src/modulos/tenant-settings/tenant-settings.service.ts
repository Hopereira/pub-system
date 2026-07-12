import {
  Injectable,
  Logger,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash } from 'crypto';
import { Repository } from 'typeorm';
import { GcsStorageService } from '../../shared/storage/gcs-storage.service';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';
import { Produto } from '../produto/entities/produto.entity';
import { Evento } from '../evento/entities/evento.entity';
import { PaginaEvento } from '../pagina-evento/entities/pagina-evento.entity';
import { Funcionario } from '../funcionario/entities/funcionario.entity';
import { Mesa } from '../mesa/entities/mesa.entity';
import { Ambiente } from '../ambiente/entities/ambiente.entity';
import { Empresa } from '../empresa/entities/empresa.entity';
import {
  ExportType,
  TENANT_EXPORT_TYPES,
  TENANT_EXPORT_FORMAT_VERSION,
  TENANT_EXPORT_SCHEMA_VERSION,
  TENANT_EXPORT_CHECKSUM_ALGORITHM,
  TENANT_EXPORT_CHECKSUM_SCOPE,
  TENANT_EXPORT_CANONICALIZATION,
  TENANT_EXPORT_EXCLUDED_CAPABILITIES,
  TenantExportManifest,
  TenantExportChecksum,
  TenantExportResponse,
  TenantExportSection,
} from './dto/export-tenant-query.dto';

export interface MediaItem {
  id: string;
  url: string;
  filename: string;
  type: 'produto' | 'evento' | 'pagina' | 'funcionario' | 'empresa' | 'orphan' | 'unknown';
  entityId?: string;
  entityName?: string;
  inUse: boolean;
  canDelete: boolean;
  warnings: string[];
}

const TENANT_PATH_PREFIX = 'tenants/';

@Injectable()
export class TenantSettingsService {
  private readonly logger = new Logger(TenantSettingsService.name);
  private readonly exportTypes = new Set<string>(TENANT_EXPORT_TYPES);
  private static readonly INCLUDED_SECTIONS: Record<ExportType, TenantExportSection[]> = {
    empresa: ['empresa'],
    cardapio: ['cardapio.ambientes', 'cardapio.produtos'],
    operacional: [
      'operacional.funcionarios',
      'operacional.mesas',
      'operacional.eventos',
      'operacional.paginasEvento',
    ],
    all: [
      'empresa',
      'cardapio.ambientes',
      'cardapio.produtos',
      'operacional.funcionarios',
      'operacional.mesas',
      'operacional.eventos',
      'operacional.paginasEvento',
    ],
  };

  constructor(
    private readonly gcsStorage: GcsStorageService,
    private readonly auditService: AuditService,
    private readonly configService: ConfigService,
    @InjectRepository(Produto)
    private readonly produtoRepo: Repository<Produto>,
    @InjectRepository(Evento)
    private readonly eventoRepo: Repository<Evento>,
    @InjectRepository(PaginaEvento)
    private readonly paginaEventoRepo: Repository<PaginaEvento>,
    @InjectRepository(Funcionario)
    private readonly funcionarioRepo: Repository<Funcionario>,
    @InjectRepository(Mesa)
    private readonly mesaRepo: Repository<Mesa>,
    @InjectRepository(Ambiente)
    private readonly ambienteRepo: Repository<Ambiente>,
    @InjectRepository(Empresa)
    private readonly empresaRepo: Repository<Empresa>,
  ) {}

  async exportTenantData(type: ExportType, tenantId: string): Promise<TenantExportResponse> {
    if (!this.exportTypes.has(type)) {
      throw new BadRequestException('Tipo de exportação inválido');
    }

    const exportAll = type === 'all';
    const manifest: TenantExportManifest = {
      includedSections: TenantSettingsService.INCLUDED_SECTIONS[type].slice(),
      recordCounts: {},
      excludedCapabilities: [...TENANT_EXPORT_EXCLUDED_CAPABILITIES],
    };
    const result: TenantExportResponse = {
      exportedAt: new Date().toISOString(),
      tenantId,
      type,
      formatVersion: TENANT_EXPORT_FORMAT_VERSION,
      schemaVersion: TENANT_EXPORT_SCHEMA_VERSION,
      manifest,
      checksum: {
        algorithm: TENANT_EXPORT_CHECKSUM_ALGORITHM,
        scope: TENANT_EXPORT_CHECKSUM_SCOPE,
        canonicalization: TENANT_EXPORT_CANONICALIZATION,
        value: '',
      },
    };

    if (exportAll || type === 'empresa') {
      const empresas = await this.empresaRepo.find({
        where: { tenantId } as any,
        order: {
          nomeFantasia: 'ASC',
          id: 'ASC',
        },
      });
      result.empresa = empresas.map(e => ({
        id: e.id,
        nomeFantasia: e.nomeFantasia,
        razaoSocial: e.razaoSocial,
        cnpj: e.cnpj,
        endereco: e.endereco,
        telefone: e.telefone,
        slug: e.slug,
        ativo: e.ativo,
        }));
      result.manifest.recordCounts.empresa = empresas.length;
    }

    if (exportAll || type === 'cardapio') {
      const [ambientes, produtos] = await Promise.all([
        this.ambienteRepo.find({
          where: { tenantId } as any,
          order: {
            nome: 'ASC',
            id: 'ASC',
          },
        }),
        this.produtoRepo.find({
          where: { tenantId } as any,
          order: {
            nome: 'ASC',
            id: 'ASC',
          },
        }),
      ]);
      result.cardapio = {
        ambientes: ambientes.map(a => ({
          id: a.id,
          nome: a.nome,
          tipo: a.tipo,
          isPontoDeRetirada: a.isPontoDeRetirada,
        })),
        produtos: produtos.map(p => ({
          id: p.id,
          nome: p.nome,
          descricao: p.descricao,
          preco: p.preco,
          categoria: p.categoria,
          urlImagem: p.urlImagem,
          ativo: p.ativo,
          ambienteId: (p.ambiente as any)?.id ?? null,
        })),
      };
      result.manifest.recordCounts['cardapio.ambientes'] = ambientes.length;
      result.manifest.recordCounts['cardapio.produtos'] = produtos.length;
    }

    if (exportAll || type === 'operacional') {
      const [funcionarios, mesas, eventos, paginasEvento] = await Promise.all([
        this.funcionarioRepo.find({
          where: { tenantId } as any,
          order: {
            nome: 'ASC',
            id: 'ASC',
          },
        }),
        this.mesaRepo.find({
          where: { tenantId } as any,
          order: {
            ambienteId: 'ASC',
            numero: 'ASC',
            id: 'ASC',
          },
        }),
        this.eventoRepo.find({
          where: { tenantId } as any,
          order: {
            dataEvento: 'ASC',
            id: 'ASC',
          },
        }),
        this.paginaEventoRepo.find({
          where: { tenantId } as any,
          order: {
            titulo: 'ASC',
            id: 'ASC',
          },
        }),
      ]);

      result.operacional = {
        funcionarios: funcionarios.map(f => ({
          id: f.id,
          nome: f.nome,
          email: f.email,
          cargo: f.cargo,
          status: f.status,
        })),
        mesas: mesas.map(m => ({
          id: m.id,
          numero: m.numero,
          status: m.status,
          ambienteId: m.ambienteId ?? null,
        })),
        eventos: eventos.map(e => ({
          id: e.id,
          titulo: e.titulo,
          descricao: e.descricao,
          dataEvento: e.dataEvento,
          valor: e.valor,
          urlImagem: e.urlImagem,
          ativo: e.ativo,
        })),
        paginasEvento: paginasEvento.map(p => ({
          id: p.id,
          titulo: p.titulo,
          urlImagem: p.urlImagem,
          ativa: p.ativa,
          corPrimaria: p.corPrimaria,
        })),
      };
      result.manifest.recordCounts['operacional.funcionarios'] = funcionarios.length;
      result.manifest.recordCounts['operacional.mesas'] = mesas.length;
      result.manifest.recordCounts['operacional.eventos'] = eventos.length;
      result.manifest.recordCounts['operacional.paginasEvento'] = paginasEvento.length;
    }

    result.checksum = this.buildChecksum({
      tenantId: result.tenantId,
      type: result.type,
      formatVersion: result.formatVersion,
      schemaVersion: result.schemaVersion,
      manifest: result.manifest,
      empresa: result.empresa,
      cardapio: result.cardapio,
      operacional: result.operacional,
    });

    this.logger.log(`📦 Exportação tipo="${type}" para tenant ${tenantId}`);

    await this.auditService.log({
      action: AuditAction.EXPORT,
      entityName: 'TenantExport',
      tenantId,
      description: `Exportação de dados: tipo=${type}`,
    }).catch(() => {});

    return result;
  }

  private buildChecksum(
    payload: Omit<TenantExportResponse, 'exportedAt' | 'checksum'>,
  ): TenantExportChecksum {
    const canonicalJson = JSON.stringify(this.canonicalizeValue(payload));

    return {
      algorithm: TENANT_EXPORT_CHECKSUM_ALGORITHM,
      scope: TENANT_EXPORT_CHECKSUM_SCOPE,
      canonicalization: TENANT_EXPORT_CANONICALIZATION,
      value: createHash('sha256').update(canonicalJson, 'utf8').digest('hex'),
    };
  }

  private canonicalizeValue(value: unknown): unknown {
    if (value instanceof Date) {
      return value.toISOString();
    }

    if (Array.isArray(value)) {
      return value.map(item => this.canonicalizeValue(item));
    }

    if (value !== null && typeof value === 'object') {
      return Object.keys(value as Record<string, unknown>)
        .sort()
        .reduce<Record<string, unknown>>((acc, key) => {
          const current = (value as Record<string, unknown>)[key];

          if (current !== undefined) {
            acc[key] = this.canonicalizeValue(current);
          }

          return acc;
        }, {});
    }

    return value;
  }

  async listMedia(tenantId: string): Promise<MediaItem[]> {
    const [gcsUrls, produtos, eventos, paginasEvento, funcionarios] = await Promise.all([
      this.gcsStorage.listTenantFiles(tenantId),
      this.produtoRepo.find({ where: { tenantId } as any }),
      this.eventoRepo.find({ where: { tenantId } as any }),
      this.paginaEventoRepo.find({ where: { tenantId } as any }),
      this.funcionarioRepo.find({ where: { tenantId } as any }),
    ]);

    const usedUrlMap = new Map<string, { type: MediaItem['type']; entityId: string; entityName: string }>();

    for (const p of produtos) {
      if (p.urlImagem) {
        usedUrlMap.set(p.urlImagem, { type: 'produto', entityId: p.id, entityName: p.nome });
      }
    }
    for (const e of eventos) {
      if (e.urlImagem) {
        usedUrlMap.set(e.urlImagem, { type: 'evento', entityId: e.id, entityName: e.titulo });
      }
    }
    for (const p of paginasEvento) {
      if (p.urlImagem) {
        usedUrlMap.set(p.urlImagem, { type: 'pagina', entityId: p.id, entityName: p.titulo });
      }
    }
    for (const f of funcionarios) {
      if (f.fotoUrl) {
        usedUrlMap.set(f.fotoUrl, { type: 'funcionario', entityId: f.id, entityName: f.nome });
      }
    }

    return gcsUrls.map(url => {
      const usage = usedUrlMap.get(url);
      const inUse = !!usage;
      const filename = url.split('/').pop() ?? url;
      const gcsPath = this.extractGcsPath(url);
      const id = Buffer.from(gcsPath).toString('base64url');

      const warnings: string[] = [];
      if (inUse) {
        warnings.push(`Imagem em uso: ${usage.type} "${usage.entityName}"`);
      }

      return {
        id,
        url,
        filename,
        type: usage?.type ?? 'orphan',
        entityId: usage?.entityId,
        entityName: usage?.entityName,
        inUse,
        canDelete: !inUse,
        warnings,
      };
    });
  }

  async deleteMedia(mediaId: string, tenantId: string): Promise<void> {
    let gcsPath: string;
    try {
      gcsPath = Buffer.from(mediaId, 'base64url').toString('utf-8');
    } catch {
      throw new BadRequestException('ID de mídia inválido.');
    }

    this.validateMediaPath(gcsPath, tenantId);

    const publicUrl = `https://storage.googleapis.com/${this.getBucketName()}/${gcsPath}`;

    const mediaList = await this.listMedia(tenantId);
    const media = mediaList.find(m => m.id === mediaId);

    if (!media) {
      throw new NotFoundException('Mídia não encontrada para este tenant.');
    }

    if (media.inUse) {
      throw new ForbiddenException(
        `Esta imagem está em uso em ${media.type === 'produto' ? 'um produto' : media.type === 'evento' ? 'um evento' : 'uma página'}. ` +
        'Remova a referência antes de excluir.',
      );
    }

    await this.gcsStorage.deleteFile(publicUrl);

    this.logger.log(`🗑️ Mídia órfã removida: ${gcsPath} (tenant ${tenantId})`);

    await this.auditService.log({
      action: AuditAction.DELETE,
      entityName: 'TenantMedia',
      entityId: mediaId,
      tenantId,
      description: `Exclusão de mídia órfã: ${gcsPath}`,
    }).catch(() => {});
  }

  private validateMediaPath(gcsPath: string, tenantId: string): void {
    if (
      gcsPath.includes('..') ||
      gcsPath.includes('%2e') ||
      gcsPath.includes('%2E') ||
      !gcsPath.startsWith(`${TENANT_PATH_PREFIX}${tenantId}/`)
    ) {
      throw new ForbiddenException('Acesso negado: este arquivo não pertence ao seu tenant.');
    }
  }

  private extractGcsPath(publicUrl: string): string {
    const bucketPrefix = 'https://storage.googleapis.com/';
    const withoutProtocol = publicUrl.replace(bucketPrefix, '');
    const slashIndex = withoutProtocol.indexOf('/');
    return slashIndex >= 0 ? withoutProtocol.slice(slashIndex + 1) : withoutProtocol;
  }

  private getBucketName(): string {
    return this.configService.get<string>('GCS_BUCKET_NAME', '');
  }
}
