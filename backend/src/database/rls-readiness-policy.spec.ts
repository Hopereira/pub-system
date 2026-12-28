import { getMetadataArgsStorage } from 'typeorm';
import { MedalhaGarcom } from '../modulos/medalha/entities/medalha-garcom.entity';
import { RetiradaItem } from '../modulos/pedido/entities/retirada-item.entity';
import { classifyRlsReadiness, RLS_READINESS_TENANT_TABLES } from './rls-readiness-policy';

describe('RLS readiness policy', () => {
  it('uses the entity-mapped plural medalha award table', () => {
    const entityTable = getMetadataArgsStorage().tables.find((table) => table.target === MedalhaGarcom)?.name;
    expect(entityTable).toBe('medalhas_garcons');
    expect(RLS_READINESS_TENANT_TABLES).toContain(entityTable);
    expect(RLS_READINESS_TENANT_TABLES).not.toContain('medalhas_garcom');
  });

  it('uses the physical retirada table name declared by its entity', () => {
    const entityTable = getMetadataArgsStorage().tables.find((table) => table.target === RetiradaItem)?.name;
    expect(entityTable).toBe('retiradas_itens');
    expect(RLS_READINESS_TENANT_TABLES).toContain(entityTable);
    expect(RLS_READINESS_TENANT_TABLES).not.toContain('retirada_itens');
  });

  it('includes tenant-scoped legal acceptance audit rows in readiness', () => {
    expect(RLS_READINESS_TENANT_TABLES).toContain('legal_acceptances');
  });

  it('warns when RLS and a policy are enabled without FORCE', () => {
    expect(classifyRlsReadiness({
      hasTenantColumn: true,
      rlsEnabled: true,
      hasPolicy: true,
      forceRls: false,
    })).toEqual({ status: 'WARN', detail: 'ENABLED_NOT_FORCED' });
  });

  it('reports FORCE distinctly as ready', () => {
    expect(classifyRlsReadiness({
      hasTenantColumn: true,
      rlsEnabled: true,
      hasPolicy: true,
      forceRls: true,
    })).toEqual({ status: 'OK', detail: 'FORCE' });
  });

  it('fails when RLS is enabled without a policy', () => {
    expect(classifyRlsReadiness({
      hasTenantColumn: true,
      rlsEnabled: true,
      hasPolicy: false,
      forceRls: true,
    })).toEqual({ status: 'FAIL', detail: 'RLS_NO_POLICY' });
  });
});

