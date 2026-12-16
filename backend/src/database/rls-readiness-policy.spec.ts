import { getMetadataArgsStorage } from 'typeorm';
import { MedalhaGarcom } from '../modulos/medalha/entities/medalha-garcom.entity';
import { classifyRlsReadiness, RLS_READINESS_TENANT_TABLES } from './rls-readiness-policy';

describe('RLS readiness policy', () => {
  it('uses the entity-mapped plural medalha award table', () => {
    const entityTable = getMetadataArgsStorage().tables.find((table) => table.target === MedalhaGarcom)?.name;
    expect(entityTable).toBe('medalhas_garcons');
    expect(RLS_READINESS_TENANT_TABLES).toContain(entityTable);
    expect(RLS_READINESS_TENANT_TABLES).not.toContain('medalhas_garcom');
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

