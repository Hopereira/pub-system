import { BadRequestException } from '@nestjs/common';
import { TenantSettingsService } from './tenant-settings.service';
import { TenantExportType, TENANT_EXPORT_EXCLUDED_CAPABILITIES } from './dto/export-tenant-query.dto';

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

  const createService = (overrides: Partial<Record<string, jest.Mock>> = {}) =>
    new TenantSettingsService(
      {} as any,
      { log: jest.fn().mockResolvedValue(undefined) } as any,
      {} as any,
      { find: overrides.produtoFind ?? jest.fn() } as any,
      { find: overrides.eventoFind ?? jest.fn() } as any,
      { find: overrides.paginaEventoFind ?? jest.fn() } as any,
      { find: overrides.funcionarioFind ?? jest.fn() } as any,
      { find: overrides.mesaFind ?? jest.fn() } as any,
      { find: overrides.ambienteFind ?? jest.fn() } as any,
      { find: overrides.empresaFind ?? jest.fn() } as any,
    );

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
});
