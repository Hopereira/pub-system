import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Tenant } from '../../common/tenant/entities/tenant.entity';
import { Empresa } from './entities/empresa.entity';
import { UpdateSlugDto } from './dto/update-slug.dto';
import { EmpresaService } from './empresa.service';

const TENANT_ID = 'tenant-a';
const ACTOR_ID = 'actor-a';

type SetupOptions = {
  tenant?: Partial<Tenant> | null;
  empresa?: Partial<Empresa> | null;
  tenantSlugOwner?: Partial<Tenant> | null;
  empresaSlugOwner?: Partial<Empresa> | null;
  saveErrorFor?: typeof Tenant | typeof Empresa;
  saveError?: unknown;
};

const setup = (options: SetupOptions = {}) => {
  const tenant = options.tenant === null ? null : {
    id: TENANT_ID,
    slug: 'slug-antigo',
    ...options.tenant,
  } as Tenant;
  const empresa = options.empresa === null ? null : {
    id: 'empresa-a',
    tenantId: TENANT_ID,
    slug: 'slug-antigo',
    ...options.empresa,
  } as Empresa;

  const manager = {
    findOne: jest.fn(async (entity: typeof Tenant | typeof Empresa, query: any) => {
      if (entity === Tenant && query.where?.id) return tenant;
      if (entity === Empresa && query.where?.tenantId) return empresa;
      if (entity === Tenant && query.where?.slug) return options.tenantSlugOwner ?? null;
      if (entity === Empresa && query.where?.slug) return options.empresaSlugOwner ?? null;
      return null;
    }),
    save: jest.fn(async (entity: typeof Tenant | typeof Empresa, value: Tenant | Empresa) => {
      if (options.saveErrorFor === entity) throw options.saveError;
      return value;
    }),
  };
  const dataSource = {
    transaction: jest.fn(async (work: (transactionManager: typeof manager) => Promise<unknown>) => work(manager)),
  };
  const empresaRepository = {
    create: jest.fn(),
    save: jest.fn(),
    find: jest.fn(),
    preload: jest.fn(),
  };
  const tenantContext = { getTenantId: jest.fn(() => TENANT_ID) };
  const tenantResolver = { invalidateCache: jest.fn() };
  const cacheInvalidation = { invalidateTenantCache: jest.fn().mockResolvedValue(undefined) };
  const auditService = { log: jest.fn().mockResolvedValue(null) };
  const service = new EmpresaService(
    empresaRepository as any,
    dataSource as any,
    tenantContext as any,
    tenantResolver as any,
    cacheInvalidation as any,
    auditService as any,
  );

  return {
    service,
    tenant,
    empresa,
    manager,
    dataSource,
    empresaRepository,
    tenantContext,
    tenantResolver,
    cacheInvalidation,
    auditService,
  };
};

describe('EmpresaService.updateSlug', () => {
  it('atualiza Tenant.slug e Empresa.slug na mesma transação e preserva o contrato', async () => {
    const context = setup();

    await expect(context.service.updateSlug({ slug: 'slug-novo' }, { id: ACTOR_ID })).resolves.toEqual({
      slug: 'slug-novo',
      publicUrl: 'https://slug-novo.pubsystem.com.br',
    });

    expect(context.dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(context.tenant?.slug).toBe('slug-novo');
    expect(context.empresa?.slug).toBe('slug-novo');
    expect(context.manager.save).toHaveBeenNthCalledWith(1, Tenant, context.tenant);
    expect(context.manager.save).toHaveBeenNthCalledWith(2, Empresa, context.empresa);
    expect(context.empresaRepository.save).not.toHaveBeenCalled();
  });

  it('usa tenantId apenas do contexto e carrega a empresa pelo mesmo tenantId', async () => {
    const context = setup();

    await context.service.updateSlug({ slug: 'slug-novo' });

    expect(context.tenantContext.getTenantId).toHaveBeenCalledTimes(1);
    expect(context.manager.findOne).toHaveBeenCalledWith(Tenant, {
      where: { id: TENANT_ID },
      lock: { mode: 'pessimistic_write' },
    });
    expect(context.manager.findOne).toHaveBeenCalledWith(Empresa, {
      where: { tenantId: TENANT_ID },
      lock: { mode: 'pessimistic_write' },
    });
  });

  it('usa locks pessimistas para serializar alterações simultâneas do mesmo tenant', async () => {
    const context = setup();

    await context.service.updateSlug({ slug: 'slug-novo' });

    const lockedQueries = context.manager.findOne.mock.calls.filter(([, query]) => query.lock?.mode === 'pessimistic_write');
    expect(lockedQueries).toEqual([
      [Tenant, { where: { id: TENANT_ID }, lock: { mode: 'pessimistic_write' } }],
      [Empresa, { where: { tenantId: TENANT_ID }, lock: { mode: 'pessimistic_write' } }],
    ]);
  });

  it('é idempotente quando os dois slugs já possuem o valor solicitado', async () => {
    const context = setup({ tenant: { slug: 'slug-atual' }, empresa: { slug: 'slug-atual' } });

    await expect(context.service.updateSlug({ slug: 'slug-atual' })).resolves.toEqual({
      slug: 'slug-atual',
      publicUrl: 'https://slug-atual.pubsystem.com.br',
    });

    expect(context.manager.save).not.toHaveBeenCalled();
    expect(context.tenantResolver.invalidateCache).not.toHaveBeenCalled();
    expect(context.cacheInvalidation.invalidateTenantCache).not.toHaveBeenCalled();
    expect(context.auditService.log).not.toHaveBeenCalled();
  });

  it('repara divergência existente quando somente uma entidade já possui o slug solicitado', async () => {
    const context = setup({ tenant: { slug: 'slug-atual' }, empresa: { slug: 'slug-divergente' } });

    await context.service.updateSlug({ slug: 'slug-atual' });

    expect(context.tenant?.slug).toBe('slug-atual');
    expect(context.empresa?.slug).toBe('slug-atual');
    expect(context.manager.save).toHaveBeenCalledTimes(2);
  });

  it('falha com TENANT_NOT_FOUND sem tentar carregar ou alterar empresa', async () => {
    const context = setup({ tenant: null });

    await expect(context.service.updateSlug({ slug: 'slug-novo' })).rejects.toMatchObject({
      constructor: NotFoundException,
      response: expect.objectContaining({ code: 'TENANT_NOT_FOUND' }),
    });

    expect(context.manager.findOne).toHaveBeenCalledTimes(1);
    expect(context.manager.save).not.toHaveBeenCalled();
    expect(context.auditService.log).not.toHaveBeenCalled();
  });

  it('falha com EMPRESA_NOT_FOUND_FOR_TENANT sem alterar Tenant', async () => {
    const context = setup({ empresa: null });

    await expect(context.service.updateSlug({ slug: 'slug-novo' })).rejects.toMatchObject({
      constructor: NotFoundException,
      response: expect.objectContaining({ code: 'EMPRESA_NOT_FOUND_FOR_TENANT' }),
    });

    expect(context.tenant?.slug).toBe('slug-antigo');
    expect(context.manager.save).not.toHaveBeenCalled();
    expect(context.auditService.log).not.toHaveBeenCalled();
  });

  it('rejeita slug pertencente a outro tenant', async () => {
    const context = setup({ tenantSlugOwner: { id: 'tenant-b' } });

    await expect(context.service.updateSlug({ slug: 'slug-ocupado' })).rejects.toMatchObject({
      constructor: ConflictException,
      response: expect.objectContaining({ code: 'SLUG_ALREADY_IN_USE_BY_TENANT' }),
    });

    expect(context.manager.save).not.toHaveBeenCalled();
  });

  it('rejeita slug pertencente a outra empresa sem usar fallback cross-tenant', async () => {
    const context = setup({ empresaSlugOwner: { id: 'empresa-b', tenantId: 'tenant-b' } });

    await expect(context.service.updateSlug({ slug: 'slug-ocupado' })).rejects.toMatchObject({
      constructor: ConflictException,
      response: expect.objectContaining({ code: 'SLUG_ALREADY_IN_USE_BY_EMPRESA' }),
    });

    expect(context.manager.findOne).toHaveBeenCalledWith(Empresa, {
      where: { tenantId: TENANT_ID },
      lock: { mode: 'pessimistic_write' },
    });
    expect(context.manager.save).not.toHaveBeenCalled();
  });

  it.each([Tenant, Empresa])('converte violação única ao salvar %p em conflito determinístico', async (entity) => {
    const context = setup({ saveErrorFor: entity, saveError: { driverError: { code: '23505' } } });

    await expect(context.service.updateSlug({ slug: 'slug-concorrente' })).rejects.toMatchObject({
      constructor: ConflictException,
      response: expect.objectContaining({ code: 'SLUG_ALREADY_IN_USE' }),
    });

    expect(context.auditService.log).not.toHaveBeenCalled();
    expect(context.cacheInvalidation.invalidateTenantCache).not.toHaveBeenCalled();
  });

  it('permite retry após conflito concorrente sem manter estado parcial', async () => {
    const context = setup();
    context.manager.save
      .mockRejectedValueOnce({ code: '23505' })
      .mockImplementation(async (_entity: typeof Tenant | typeof Empresa, value: Tenant | Empresa) => value);

    await expect(context.service.updateSlug({ slug: 'slug-concorrente' })).rejects.toMatchObject({
      constructor: ConflictException,
      response: expect.objectContaining({ code: 'SLUG_ALREADY_IN_USE' }),
    });

    if (context.tenant) context.tenant.slug = 'slug-antigo';
    if (context.empresa) context.empresa.slug = 'slug-antigo';
    await expect(context.service.updateSlug({ slug: 'slug-retry' })).resolves.toMatchObject({ slug: 'slug-retry' });
    expect(context.tenant?.slug).toBe('slug-retry');
    expect(context.empresa?.slug).toBe('slug-retry');
  });

  it('não tenta salvar Empresa quando a atualização de Tenant falha e a transação rejeita', async () => {
    const failure = new Error('tenant write failed');
    const context = setup({ saveErrorFor: Tenant, saveError: failure });

    await expect(context.service.updateSlug({ slug: 'slug-novo' })).rejects.toBe(failure);

    expect(context.manager.save).toHaveBeenCalledTimes(1);
    expect(context.manager.save).toHaveBeenCalledWith(Tenant, context.tenant);
    expect(context.auditService.log).not.toHaveBeenCalled();
  });

  it('rejeita a transação quando Empresa falha depois do save de Tenant', async () => {
    const failure = new Error('empresa write failed');
    const context = setup({ saveErrorFor: Empresa, saveError: failure });

    await expect(context.service.updateSlug({ slug: 'slug-novo' })).rejects.toBe(failure);

    expect(context.manager.save).toHaveBeenNthCalledWith(1, Tenant, context.tenant);
    expect(context.manager.save).toHaveBeenNthCalledWith(2, Empresa, context.empresa);
    expect(context.auditService.log).not.toHaveBeenCalled();
    expect(context.tenantResolver.invalidateCache).not.toHaveBeenCalled();
  });

  it('normaliza maiúsculas e espaços externos reutilizando o normalizador do DTO', async () => {
    const context = setup();

    await expect(context.service.updateSlug({ slug: '  SLUG-NOVO  ' })).resolves.toMatchObject({ slug: 'slug-novo' });
    expect(context.tenant?.slug).toBe('slug-novo');
    expect(context.empresa?.slug).toBe('slug-novo');
  });

  it('rejeita slug reservado com código de domínio', async () => {
    const context = setup();

    await expect(context.service.updateSlug({ slug: ' ADMIN ' })).rejects.toMatchObject({
      constructor: BadRequestException,
      response: expect.objectContaining({ code: 'SLUG_RESERVED' }),
    });

    expect(context.dataSource.transaction).not.toHaveBeenCalled();
  });

  it('invalida slugs antigo e novo e registra auditoria sem PII após commit', async () => {
    const context = setup({ empresa: { slug: 'empresa-antiga' } });

    await context.service.updateSlug({ slug: 'slug-novo' }, { id: ACTOR_ID });

    expect(context.tenantResolver.invalidateCache).toHaveBeenCalledWith(TENANT_ID, 'slug-antigo');
    expect(context.tenantResolver.invalidateCache).toHaveBeenCalledWith(TENANT_ID, 'empresa-antiga');
    expect(context.tenantResolver.invalidateCache).toHaveBeenCalledWith(TENANT_ID, 'slug-novo');
    expect(context.cacheInvalidation.invalidateTenantCache).toHaveBeenCalledWith(TENANT_ID);
    expect(context.auditService.log).toHaveBeenCalledWith(expect.objectContaining({
      action: 'UPDATE',
      entityName: 'tenant_slug',
      entityId: TENANT_ID,
      tenantId: TENANT_ID,
      actorId: ACTOR_ID,
      method: 'PATCH',
      endpoint: '/empresa/slug',
      oldData: { tenantSlug: 'slug-antigo', empresaSlug: 'empresa-antiga' },
      newData: { slug: 'slug-novo', synchronized: true },
    }));
    const auditPayload = context.auditService.log.mock.calls[0][0];
    expect(auditPayload).not.toHaveProperty('funcionarioEmail');
    expect(auditPayload).not.toHaveProperty('ipAddress');
    expect(auditPayload).not.toHaveProperty('userAgent');
  });
});

describe('UpdateSlugDto', () => {
  it.each([
    ['  SLUG-NOVO  ', 'slug-novo'],
    ['slug-novo', 'slug-novo'],
  ])('normaliza %p antes da validação', async (input, expected) => {
    const dto = plainToInstance(UpdateSlugDto, { slug: input });

    await expect(validate(dto)).resolves.toHaveLength(0);
    expect(dto.slug).toBe(expected);
  });

  it.each(['slug com espaco', '-slug-invalido', 'slug_invalido', 'ab'])('rejeita formato inválido %p', async (slug) => {
    const dto = plainToInstance(UpdateSlugDto, { slug });

    expect(await validate(dto)).not.toHaveLength(0);
  });
});
