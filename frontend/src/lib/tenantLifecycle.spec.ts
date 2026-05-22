import {
  getTenantDisplayStatus,
  getTenantTrialDisplay,
  isTenantDemo,
  isTrialExpired,
  applyLifecycleFilter,
  getTenantRowClassName,
  TenantLifecycleInput,
} from './tenantLifecycle';

const future = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
const past = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();

const demoTrial: TenantLifecycleInput = {
  status: 'TRIAL',
  lifecycleType: 'DEMO_INTERNAL',
  trialEndsAt: past,
};

const demoAtivo: TenantLifecycleInput = {
  status: 'ATIVO',
  lifecycleType: 'DEMO_INTERNAL',
  trialEndsAt: null,
};

const demoEnterprise: TenantLifecycleInput = {
  status: 'ATIVO',
  lifecycleType: 'DEMO_INTERNAL',
  trialEndsAt: null,
};

const trialAtivo: TenantLifecycleInput = {
  status: 'TRIAL',
  lifecycleType: 'NORMAL',
  trialEndsAt: future,
};

const trialVencido: TenantLifecycleInput = {
  status: 'TRIAL',
  lifecycleType: 'NORMAL',
  trialEndsAt: past,
};

const suspensoComDeletion: TenantLifecycleInput = {
  status: 'SUSPENSO',
  lifecycleType: 'NORMAL',
  scheduledDeletionAt: future,
};

const suspensoSemDeletion: TenantLifecycleInput = {
  status: 'SUSPENSO',
  lifecycleType: 'NORMAL',
};

const ativo: TenantLifecycleInput = {
  status: 'ATIVO',
  lifecycleType: 'NORMAL',
};

describe('isTenantDemo', () => {
  it('retorna true para DEMO_INTERNAL', () => {
    expect(isTenantDemo(demoTrial)).toBe(true);
  });
  it('retorna false para NORMAL', () => {
    expect(isTenantDemo(trialAtivo)).toBe(false);
  });
});

describe('isTrialExpired', () => {
  it('DEMO_INTERNAL + trialEndsAt no passado → false (protegido)', () => {
    expect(isTrialExpired(demoTrial)).toBe(false);
  });
  it('NORMAL + TRIAL + data passada → true', () => {
    expect(isTrialExpired(trialVencido)).toBe(true);
  });
  it('NORMAL + TRIAL + data futura → false', () => {
    expect(isTrialExpired(trialAtivo)).toBe(false);
  });
  it('ATIVO → false', () => {
    expect(isTrialExpired(ativo)).toBe(false);
  });
});

describe('getTenantTrialDisplay', () => {
  it('DEMO_INTERNAL → —', () => {
    expect(getTenantTrialDisplay(demoTrial)).toBe('—');
  });
  it('DEMO_INTERNAL com plano ENTERPRISE → —', () => {
    expect(getTenantTrialDisplay(demoEnterprise)).toBe('—');
  });
  it('TRIAL ativo → dias positivos', () => {
    const label = getTenantTrialDisplay(trialAtivo);
    expect(label).toMatch(/^\d+d$/);
    expect(parseInt(label)).toBeGreaterThan(0);
  });
  it('TRIAL vencido → Expirado', () => {
    expect(getTenantTrialDisplay(trialVencido)).toBe('Expirado');
  });
  it('ATIVO → —', () => {
    expect(getTenantTrialDisplay(ativo)).toBe('—');
  });
});

describe('getTenantDisplayStatus', () => {
  it('DEMO_INTERNAL → label DEMO, canSuspend false, canDelete false, showTrialDays false', () => {
    const s = getTenantDisplayStatus(demoTrial);
    expect(s.label).toBe('DEMO');
    expect(s.variant).toBe('demo');
    expect(s.showTrialDays).toBe(false);
    expect(s.trialLabel).toBe('—');
    expect(s.canSuspend).toBe(false);
    expect(s.canDelete).toBe(false);
    expect(s.canHardDelete).toBe(false);
  });

  it('DEMO_INTERNAL (ATIVO) com plano ENTERPRISE → label DEMO, não ATIVO', () => {
    const s = getTenantDisplayStatus(demoEnterprise);
    expect(s.label).toBe('DEMO');
  });

  it('NORMAL + TRIAL ativo → label TRIAL, showTrialDays true', () => {
    const s = getTenantDisplayStatus(trialAtivo);
    expect(s.label).toBe('TRIAL');
    expect(s.variant).toBe('trial');
    expect(s.showTrialDays).toBe(true);
    expect(s.trialLabel).not.toBe('—');
  });

  it('NORMAL + TRIAL vencido → label TRIAL VENCIDO', () => {
    const s = getTenantDisplayStatus(trialVencido);
    expect(s.label).toBe('TRIAL VENCIDO');
    expect(s.variant).toBe('trial_expired');
    expect(s.trialLabel).toBe('Expirado');
  });

  it('SUSPENSO com scheduledDeletionAt → label PENDENTE EXCLUSÃO', () => {
    const s = getTenantDisplayStatus(suspensoComDeletion);
    expect(s.label).toBe('PENDENTE EXCLUSÃO');
    expect(s.variant).toBe('pending_deletion');
    expect(s.canHardDelete).toBe(true);
  });

  it('SUSPENSO sem scheduledDeletionAt → label SUSPENSO', () => {
    const s = getTenantDisplayStatus(suspensoSemDeletion);
    expect(s.label).toBe('SUSPENSO');
    expect(s.variant).toBe('suspenso');
  });

  it('ATIVO → label ATIVO, canSuspend true', () => {
    const s = getTenantDisplayStatus(ativo);
    expect(s.label).toBe('ATIVO');
    expect(s.canSuspend).toBe(true);
  });
});

describe('getTenantRowClassName', () => {
  it('DEMO_INTERNAL → bg-purple', () => {
    expect(getTenantRowClassName(demoTrial)).toContain('purple');
  });
  it('scheduledDeletionAt → bg-red', () => {
    expect(getTenantRowClassName(suspensoComDeletion)).toContain('red');
  });
  it('TRIAL vencido → bg-orange', () => {
    expect(getTenantRowClassName(trialVencido)).toContain('orange');
  });
  it('ATIVO normal → string vazia', () => {
    expect(getTenantRowClassName(ativo)).toBe('');
  });
});

describe('applyLifecycleFilter', () => {
  const all = [demoTrial, demoAtivo, trialAtivo, trialVencido, suspensoComDeletion, suspensoSemDeletion, ativo];

  it('all → retorna todos', () => {
    expect(applyLifecycleFilter(all, 'all')).toHaveLength(all.length);
  });

  it('DEMO → apenas DEMO_INTERNAL', () => {
    const r = applyLifecycleFilter(all, 'DEMO');
    expect(r.every((t) => t.lifecycleType === 'DEMO_INTERNAL')).toBe(true);
    expect(r.length).toBe(2);
  });

  it('TRIAL_ATIVO → apenas trial ativo NORMAL (sem DEMO)', () => {
    const r = applyLifecycleFilter(all, 'TRIAL_ATIVO');
    expect(r).toContain(trialAtivo);
    expect(r).not.toContain(demoTrial);
    expect(r).not.toContain(trialVencido);
  });

  it('TRIAL_VENCIDO → apenas trial vencido NORMAL (sem DEMO)', () => {
    const r = applyLifecycleFilter(all, 'TRIAL_VENCIDO');
    expect(r).toContain(trialVencido);
    expect(r).not.toContain(demoTrial);
    expect(r).not.toContain(trialAtivo);
  });

  it('SUSPENSO → suspensos NORMAL (sem DEMO)', () => {
    const r = applyLifecycleFilter(all, 'SUSPENSO');
    r.forEach((t) => {
      expect(t.status).toBe('SUSPENSO');
      expect(t.lifecycleType).not.toBe('DEMO_INTERNAL');
    });
  });

  it('PENDENTE_EXCLUSAO → apenas scheduledDeletionAt preenchido', () => {
    const r = applyLifecycleFilter(all, 'PENDENTE_EXCLUSAO');
    expect(r).toContain(suspensoComDeletion);
    expect(r).not.toContain(suspensoSemDeletion);
  });

  it('ATIVO → apenas ATIVO NORMAL', () => {
    const r = applyLifecycleFilter(all, 'ATIVO');
    expect(r).toContain(ativo);
    expect(r).not.toContain(demoAtivo);
  });
});
