import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { TenantSettingsService } from './tenant-settings.service';
import { GcsStorageService } from '../../shared/storage/gcs-storage.service';
import {
  TenantExportType,
  TENANT_EXPORT_EXCLUDED_CAPABILITIES,
  TENANT_EXPORT_CHECKSUM_ALGORITHM,
  TENANT_EXPORT_CHECKSUM_SCOPE,
  TENANT_EXPORT_CANONICALIZATION,
} from './dto/export-tenant-query.dto';

describe('TenantSettingsService', () => {
  const produto = (id: string, ambienteId: string | null = null) => ({
    id,
    nome: `produto-${id}`,
    descricao: `descricao-${id}`,
    preco: 10,
    categoria: 'principal',
    urlImagem: `https://example.com/${id}.png`,
    ativo: true,
    ambiente: ambienteId ? { id: ambienteId } : null,
  });

  const createService = (
    overrides: Partial<Record<string, jest.Mock>> = {},
    gcsStorage: GcsStorageService = {} as GcsStorageService,
  ) =>
    new TenantSettingsService(
      gcsStorage,
      { log: jest.fn().mockResolvedValue(undefined) } as any,
      { get: jest.fn((key: string) => key === 'GCS_BUCKET_NAME' ? 'synthetic-bucket' : undefined) } as any,
      { find: overrides.produtoFind ?? jest.fn() } as any,
      { find: overrides.eventoFind ?? jest.fn() } as any,
      { find: overrides.paginaEventoFind ?? jest.fn() } as any,
      { find: overrides.funcionarioFind ?? jest.fn() } as any,
      { find: overrides.mesaFind ?? jest.fn() } as any,
      { find: overrides.ambienteFind ?? jest.fn() } as any,
      { find: overrides.empresaFind ?? jest.fn() } as any,
    );

  it('lista e remove somente mídia órfã do tenant autenticado', async () => {
    const objects = new Map([
      ['tenants/tenant-a/orphan-a.png', 'a'],
      ['tenants/tenant-b/orphan-b.png', 'b'],
    ]);
    const getFiles = jest.fn(async ({ prefix }: { prefix: string }) => [
      [...objects.keys()]
        .filter(name => name.startsWith(prefix))
        .map(name => ({ name })),
    ] as any);
    const deleteObject = jest.fn(async (name: string) => {
      objects.delete(name);
    });
    const storage = Object.create(GcsStorageService.prototype) as GcsStorageService;
    (storage as any).bucket = 'synthetic-bucket';
    (storage as any).logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
    (storage as any).storage = {
      bucket: jest.fn(() => ({
        getFiles,
        file: (name: string) => ({ delete: () => deleteObject(name) }),
      })),
    };

    const emptyFind = jest.fn().mockResolvedValue([]);
    const service = createService({
      produtoFind: emptyFind,
      eventoFind: emptyFind,
      paginaEventoFind: emptyFind,
      funcionarioFind: emptyFind,
    }, storage);
    const listedForA = await service.listMedia('tenant-a');
    const mediaAId = Buffer.from('tenants/tenant-a/orphan-a.png').toString('base64url');
    const mediaBId = Buffer.from('tenants/tenant-b/orphan-b.png').toString('base64url');

    expect(listedForA.map(item => item.id)).toEqual([mediaAId]);
    expect(getFiles).toHaveBeenCalledWith({ prefix: 'tenants/tenant-a/' });

    await service.deleteMedia(mediaAId, 'tenant-a');
    expect(deleteObject).toHaveBeenCalledWith('tenants/tenant-a/orphan-a.png');
    expect(objects.has('tenants/tenant-a/orphan-a.png')).toBe(false);
    expect(objects.has('tenants/tenant-b/orphan-b.png')).toBe(true);

    await expect(service.deleteMedia(mediaBId, 'tenant-a')).rejects.toThrow(ForbiddenException);
    expect(deleteObject).not.toHaveBeenCalledWith('tenants/tenant-b/orphan-b.png');
    expect(objects.get('tenants/tenant-b/orphan-b.png')).toBe('b');
  });

  const checksum = (service: TenantSettingsService, payload: Record<string, unknown>) =>
    (service as any).buildChecksum(payload);

  const expectedOrders = {
    empresa: {
      nomeFantasia: 'ASC',
      id: 'ASC',
    },
    cardapio: {
      nome: 'ASC',
      id: 'ASC',
    },
    operacional: {
      funcionarios: {
        nome: 'ASC',
        id: 'ASC',
      },
      mesas: {
        ambienteId: 'ASC',
        numero: 'ASC',
        id: 'ASC',
      },
      eventos: {
        dataEvento: 'ASC',
        id: 'ASC',
      },
      paginasEvento: {
        titulo: 'ASC',
        id: 'ASC',
      },
    },
  } as const;

  it('rejeita type invalido em chamadas internas ao service', async () => {
    const service = createService();

    await expect(
      service.exportTenantData('invalid' as any, 'tenant-1'),
    ).rejects.toThrow(BadRequestException);
  });

  it.each([
    TenantExportType.EMPRESA,
    TenantExportType.CARDAPIO,
    TenantExportType.OPERACIONAL,
    TenantExportType.ALL,
  ])('monta manifesto para %s', async type => {
    const empresaFind = jest.fn().mockResolvedValue([{ id: 'e1', nomeFantasia: 'A', razaoSocial: 'A', cnpj: '1', endereco: 'R1', telefone: '1', slug: 'a', ativo: true }]);
    const ambienteFind = jest.fn().mockResolvedValue([{ id: 'amb-1' }, { id: 'amb-2' }]);
    const produtoFind = jest.fn().mockResolvedValue([produto('p1', 'amb-1'), produto('p2', null)]);
    const funcionarioFind = jest.fn().mockResolvedValue([{ id: 'f1', nome: 'F1', email: 'f1@example.com', cargo: 'ADMIN', status: 'ATIVO' }, { id: 'f2', nome: 'F2', email: 'f2@example.com', cargo: 'ADMIN', status: 'ATIVO' }, { id: 'f3', nome: 'F3', email: 'f3@example.com', cargo: 'ADMIN', status: 'ATIVO' }]);
    const mesaFind = jest.fn().mockResolvedValue([{ id: 'm1', numero: 1, status: 'LIVRE', ambienteId: 'amb-1' }]);
    const eventoFind = jest.fn().mockResolvedValue([{ id: 'ev1', titulo: 'EV1', descricao: 'D1', dataEvento: new Date(), valor: 10, urlImagem: null, ativo: true }]);
    const paginaEventoFind = jest.fn().mockResolvedValue([{ id: 'pg1', titulo: 'PG1', urlImagem: null, ativa: true, corPrimaria: '#fff' }]);
    const service = createService({ empresaFind, ambienteFind, produtoFind, funcionarioFind, mesaFind, eventoFind, paginaEventoFind });

    const result = await service.exportTenantData(type, 'tenant-1');

    expect(result.exportedAt).toEqual(expect.any(String));
    expect(result.tenantId).toBe('tenant-1');
    expect(result.type).toBe(type);
    expect(result.formatVersion).toBe('1.0');
    expect(result.schemaVersion).toBe('1');
    expect(result.manifest.excludedCapabilities).toEqual(TENANT_EXPORT_EXCLUDED_CAPABILITIES);

    const expectedSectionsByType = {
      [TenantExportType.EMPRESA]: ['empresa'],
      [TenantExportType.CARDAPIO]: ['cardapio.ambientes', 'cardapio.produtos'],
      [TenantExportType.OPERACIONAL]: [
        'operacional.funcionarios',
        'operacional.mesas',
        'operacional.eventos',
        'operacional.paginasEvento',
      ],
      [TenantExportType.ALL]: [
        'empresa',
        'cardapio.ambientes',
        'cardapio.produtos',
        'operacional.funcionarios',
        'operacional.mesas',
        'operacional.eventos',
        'operacional.paginasEvento',
      ],
    } as const;

    expect(result.manifest.includedSections).toEqual(expectedSectionsByType[type]);

    if (type === TenantExportType.EMPRESA || type === TenantExportType.ALL) {
      expect(result.manifest.recordCounts.empresa).toBe(1);
      expect(empresaFind).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1' },
        order: expectedOrders.empresa,
      });
    } else {
      expect(result.manifest.recordCounts.empresa).toBeUndefined();
    }

    if (type === TenantExportType.CARDAPIO || type === TenantExportType.ALL) {
      expect(result.manifest.recordCounts['cardapio.ambientes']).toBe(2);
      expect(result.manifest.recordCounts['cardapio.produtos']).toBe(2);
      expect(ambienteFind).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1' },
        order: expectedOrders.cardapio,
      });
      expect(produtoFind).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1' },
        order: expectedOrders.cardapio,
      });
    } else {
      expect(result.manifest.recordCounts['cardapio.ambientes']).toBeUndefined();
      expect(result.manifest.recordCounts['cardapio.produtos']).toBeUndefined();
    }

    if (type === TenantExportType.OPERACIONAL || type === TenantExportType.ALL) {
      expect(result.manifest.recordCounts['operacional.funcionarios']).toBe(3);
      expect(result.manifest.recordCounts['operacional.mesas']).toBe(1);
      expect(result.manifest.recordCounts['operacional.eventos']).toBe(1);
      expect(result.manifest.recordCounts['operacional.paginasEvento']).toBe(1);
      expect(funcionarioFind).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1' },
        order: expectedOrders.operacional.funcionarios,
      });
      expect(mesaFind).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1' },
        order: expectedOrders.operacional.mesas,
      });
      expect(eventoFind).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1' },
        order: expectedOrders.operacional.eventos,
      });
      expect(paginaEventoFind).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1' },
        order: expectedOrders.operacional.paginasEvento,
      });
    } else {
      expect(result.manifest.recordCounts['operacional.funcionarios']).toBeUndefined();
      expect(result.manifest.recordCounts['operacional.mesas']).toBeUndefined();
      expect(result.manifest.recordCounts['operacional.eventos']).toBeUndefined();
      expect(result.manifest.recordCounts['operacional.paginasEvento']).toBeUndefined();
    }

    expect(empresaFind).toHaveBeenCalledTimes(type === TenantExportType.EMPRESA || type === TenantExportType.ALL ? 1 : 0);
    expect(ambienteFind).toHaveBeenCalledTimes(type === TenantExportType.CARDAPIO || type === TenantExportType.ALL ? 1 : 0);
    expect(produtoFind).toHaveBeenCalledTimes(type === TenantExportType.CARDAPIO || type === TenantExportType.ALL ? 1 : 0);
    expect(funcionarioFind).toHaveBeenCalledTimes(type === TenantExportType.OPERACIONAL || type === TenantExportType.ALL ? 1 : 0);
    expect(mesaFind).toHaveBeenCalledTimes(type === TenantExportType.OPERACIONAL || type === TenantExportType.ALL ? 1 : 0);
    expect(eventoFind).toHaveBeenCalledTimes(type === TenantExportType.OPERACIONAL || type === TenantExportType.ALL ? 1 : 0);
    expect(paginaEventoFind).toHaveBeenCalledTimes(type === TenantExportType.OPERACIONAL || type === TenantExportType.ALL ? 1 : 0);
  });

  it('mantem seções e contagens zeradas quando arrays voltam vazios', async () => {
    const service = createService({
      empresaFind: jest.fn().mockResolvedValue([]),
      ambienteFind: jest.fn().mockResolvedValue([]),
      produtoFind: jest.fn().mockResolvedValue([]),
      funcionarioFind: jest.fn().mockResolvedValue([]),
      mesaFind: jest.fn().mockResolvedValue([]),
      eventoFind: jest.fn().mockResolvedValue([]),
      paginaEventoFind: jest.fn().mockResolvedValue([]),
    });

    const result = await service.exportTenantData(TenantExportType.ALL, 'tenant-1');

    expect(result.manifest.includedSections).toEqual([
      'empresa',
      'cardapio.ambientes',
      'cardapio.produtos',
      'operacional.funcionarios',
      'operacional.mesas',
      'operacional.eventos',
      'operacional.paginasEvento',
    ]);
    expect(result.manifest.recordCounts).toEqual({
      empresa: 0,
      'cardapio.ambientes': 0,
      'cardapio.produtos': 0,
      'operacional.funcionarios': 0,
      'operacional.mesas': 0,
      'operacional.eventos': 0,
      'operacional.paginasEvento': 0,
    });
  });

  it('gera checksum estável para mesmo conteúdo mesmo com exportedAt diferente', async () => {
    const empresaFind = jest.fn().mockResolvedValue([{ id: 'e1', nomeFantasia: 'A', razaoSocial: 'A', cnpj: '1', endereco: 'R1', telefone: '1', slug: 'a', ativo: true }]);
    const ambienteFind = jest.fn().mockResolvedValue([{ id: 'amb-1', nome: 'Ambiente 1', tipo: 'ATENDIMENTO', isPontoDeRetirada: false }]);
    const produtoFind = jest.fn().mockResolvedValue([produto('p1', 'amb-1')]);
    const funcionarioFind = jest.fn().mockResolvedValue([{ id: 'f1', nome: 'F1', email: 'f1@example.com', cargo: 'ADMIN', status: 'ATIVO' }]);
    const mesaFind = jest.fn().mockResolvedValue([{ id: 'm1', numero: 1, status: 'LIVRE', ambienteId: 'amb-1' }]);
    const eventoFind = jest.fn().mockResolvedValue([{ id: 'ev1', titulo: 'EV1', descricao: 'D1', dataEvento: new Date('2026-07-11T10:00:00.000Z'), valor: 10, urlImagem: null, ativo: true }]);
    const paginaEventoFind = jest.fn().mockResolvedValue([{ id: 'pg1', titulo: 'PG1', urlImagem: null, ativa: true, corPrimaria: '#fff' }]);
    const service = createService({ empresaFind, ambienteFind, produtoFind, funcionarioFind, mesaFind, eventoFind, paginaEventoFind });

    jest.useFakeTimers();
    try {
      jest.setSystemTime(new Date('2026-07-11T10:00:00.000Z'));
      const first = await service.exportTenantData(TenantExportType.ALL, 'tenant-1');

      jest.setSystemTime(new Date('2026-07-11T10:00:01.000Z'));
      const second = await service.exportTenantData(TenantExportType.ALL, 'tenant-1');

      expect(first.exportedAt).not.toEqual(second.exportedAt);
      expect(first.checksum.value).toBe(second.checksum.value);
      expect(first.checksum).toEqual({
        algorithm: TENANT_EXPORT_CHECKSUM_ALGORITHM,
        scope: TENANT_EXPORT_CHECKSUM_SCOPE,
        canonicalization: TENANT_EXPORT_CANONICALIZATION,
        value: expect.stringMatching(/^[a-f0-9]{64}$/),
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('altera o checksum quando o dado exportado muda', async () => {
    const empresaFind = jest
      .fn()
      .mockResolvedValueOnce([{ id: 'e1', nomeFantasia: 'A', razaoSocial: 'A', cnpj: '1', endereco: 'R1', telefone: '1', slug: 'a', ativo: true }])
      .mockResolvedValueOnce([{ id: 'e1', nomeFantasia: 'B', razaoSocial: 'A', cnpj: '1', endereco: 'R1', telefone: '1', slug: 'a', ativo: true }]);
    const service = createService({ empresaFind });

    const first = await service.exportTenantData(TenantExportType.EMPRESA, 'tenant-1');
    const second = await service.exportTenantData(TenantExportType.EMPRESA, 'tenant-1');

    expect(first.checksum.value).not.toBe(second.checksum.value);
  });

  it('canonicaliza chaves de objetos em ordem estável e preserva valores nulos e undefined omitido', () => {
    const service = createService();

    const first = checksum(service, {
      tenantId: 'tenant-1',
      type: TenantExportType.ALL,
      formatVersion: '1.0',
      schemaVersion: '1',
      manifest: {
        includedSections: ['empresa'],
        recordCounts: { empresa: 0, cardapio: undefined, operacional: 0 } as any,
        excludedCapabilities: [],
      },
      empresa: [
        {
          a: null,
          b: '',
          c: 0,
          d: false,
          e: [],
          f: {},
          g: undefined,
        },
      ],
    });

    const second = checksum(service, {
      formatVersion: '1.0',
      schemaVersion: '1',
      tenantId: 'tenant-1',
      type: TenantExportType.ALL,
      manifest: {
        excludedCapabilities: [],
        includedSections: ['empresa'],
        recordCounts: { operacional: 0, empresa: 0 } as any,
      },
      empresa: [
        {
          f: {},
          e: [],
          d: false,
          c: 0,
          b: '',
          a: null,
        },
      ],
    });

    expect(first.value).toBe(second.value);
    expect(first).toMatchObject({
      algorithm: TENANT_EXPORT_CHECKSUM_ALGORITHM,
      scope: TENANT_EXPORT_CHECKSUM_SCOPE,
      canonicalization: TENANT_EXPORT_CANONICALIZATION,
    });
    expect(first.value).toMatch(/^[a-f0-9]{64}$/);
  });

  it('muda o checksum quando a ordem do array muda', () => {
    const service = createService();

    const ascending = checksum(service, {
      tenantId: 'tenant-1',
      type: TenantExportType.ALL,
      formatVersion: '1.0',
      schemaVersion: '1',
      manifest: {
        includedSections: ['empresa'],
        recordCounts: { empresa: 2 },
        excludedCapabilities: [],
      },
      empresa: [
        { id: 'a', nomeFantasia: 'A' },
        { id: 'b', nomeFantasia: 'B' },
      ],
    });

    const descending = checksum(service, {
      tenantId: 'tenant-1',
      type: TenantExportType.ALL,
      formatVersion: '1.0',
      schemaVersion: '1',
      manifest: {
        includedSections: ['empresa'],
        recordCounts: { empresa: 2 },
        excludedCapabilities: [],
      },
      empresa: [
        { id: 'b', nomeFantasia: 'B' },
        { id: 'a', nomeFantasia: 'A' },
      ],
    });

    expect(ascending.value).not.toBe(descending.value);
  });

  it('inclui tenantId, type, manifesto e versão no checksum', () => {
    const service = createService();
    const base = {
      tenantId: 'tenant-1',
      type: TenantExportType.ALL,
      formatVersion: '1.0',
      schemaVersion: '1',
      manifest: {
        includedSections: ['empresa'],
        recordCounts: { empresa: 1 },
        excludedCapabilities: [],
      },
      empresa: [{ id: 'a', nomeFantasia: 'A' }],
    };

    const baseChecksum = checksum(service, base);
    expect(baseChecksum.value).toMatch(/^[a-f0-9]{64}$/);

    expect(checksum(service, { ...base, tenantId: 'tenant-2' }).value).not.toBe(baseChecksum.value);
    expect(checksum(service, { ...base, type: TenantExportType.EMPRESA }).value).not.toBe(baseChecksum.value);
    expect(checksum(service, { ...base, formatVersion: '2.0' }).value).not.toBe(baseChecksum.value);
    expect(checksum(service, { ...base, schemaVersion: '2' }).value).not.toBe(baseChecksum.value);
    expect(checksum(service, {
      ...base,
      manifest: {
        includedSections: ['empresa'],
        recordCounts: { empresa: 2 },
        excludedCapabilities: [],
      },
    }).value).not.toBe(baseChecksum.value);
  });
});
