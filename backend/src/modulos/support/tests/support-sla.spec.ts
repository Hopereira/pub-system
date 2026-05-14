import {
  calculateSla,
  evaluateFirstResponse,
  evaluateResolution,
  isSlaBreached,
  isSlaWarning,
  getSlaPolicy,
} from '../support-sla.policy';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function hoursAgo(h: number): Date {
  return new Date(Date.now() - h * 60 * 60 * 1000);
}

function hoursFromNow(h: number): Date {
  return new Date(Date.now() + h * 60 * 60 * 1000);
}

// ─── calculateSla ─────────────────────────────────────────────────────────────

describe('calculateSla — por plano', () => {
  it('FREE: 72h primeira resposta, 120h resolução, sem boost', () => {
    const sla = calculateSla('FREE', 'outro', 'medium');
    expect(sla.slaTier).toBe('standard');
    expect(sla.planCode).toBe('FREE');
    const expectedFirst = new Date(Date.now() + 72 * 60 * 60 * 1000);
    expect(Math.abs(sla.firstResponseDueAt.getTime() - expectedFirst.getTime())).toBeLessThan(5000);
    const expectedRes = new Date(Date.now() + 120 * 60 * 60 * 1000);
    expect(Math.abs(sla.resolutionDueAt.getTime() - expectedRes.getTime())).toBeLessThan(5000);
    expect(sla.priorityBoost).toBe(false);
  });

  it('BASIC: 24h primeira resposta, 72h resolução', () => {
    const sla = calculateSla('BASIC', 'outro', 'medium');
    expect(sla.slaTier).toBe('standard');
    const expectedFirst = new Date(Date.now() + 24 * 60 * 60 * 1000);
    expect(Math.abs(sla.firstResponseDueAt.getTime() - expectedFirst.getTime())).toBeLessThan(5000);
  });

  it('PRO: 8h primeira resposta, 48h resolução', () => {
    const sla = calculateSla('PRO', 'outro', 'low');
    expect(sla.slaTier).toBe('priority');
    const expectedFirst = new Date(Date.now() + 8 * 60 * 60 * 1000);
    expect(Math.abs(sla.firstResponseDueAt.getTime() - expectedFirst.getTime())).toBeLessThan(5000);
    const expectedRes = new Date(Date.now() + 48 * 60 * 60 * 1000);
    expect(Math.abs(sla.resolutionDueAt.getTime() - expectedRes.getTime())).toBeLessThan(5000);
  });

  it('ENTERPRISE: 2h primeira resposta, 24h resolução, tier enterprise', () => {
    const sla = calculateSla('ENTERPRISE', 'outro', 'medium');
    expect(sla.slaTier).toBe('enterprise');
    expect(sla.planCode).toBe('ENTERPRISE');
    const expectedFirst = new Date(Date.now() + 2 * 60 * 60 * 1000);
    expect(Math.abs(sla.firstResponseDueAt.getTime() - expectedFirst.getTime())).toBeLessThan(5000);
  });

  it('planCode null/undefined usa FREE', () => {
    const sla1 = calculateSla(null, 'outro', 'medium');
    const sla2 = calculateSla(undefined, 'outro', 'medium');
    expect(sla1.planCode).toBe('FREE');
    expect(sla2.planCode).toBe('FREE');
  });

  it('planCode minúsculo é normalizado', () => {
    const sla = calculateSla('pro', 'outro', 'medium');
    expect(sla.slaTier).toBe('priority');
  });
});

// ─── suporte_prioritario / priority boost ────────────────────────────────────

describe('calculateSla — priority boost', () => {
  it('PRO + categoria crítica (caixa) aplica boost', () => {
    const sla = calculateSla('PRO', 'caixa', 'medium');
    expect(sla.priorityBoost).toBe(true);
  });

  it('PRO + prioridade high aplica boost', () => {
    const sla = calculateSla('PRO', 'outro', 'high');
    expect(sla.priorityBoost).toBe(true);
  });

  it('PRO + categoria não crítica + priority low: sem boost', () => {
    const sla = calculateSla('PRO', 'outro', 'low');
    expect(sla.priorityBoost).toBe(false);
  });

  it('ENTERPRISE + qualquer categoria tem tier enterprise', () => {
    const sla = calculateSla('ENTERPRISE', 'outro', 'low');
    expect(sla.slaTier).toBe('enterprise');
  });

  it('FREE nunca tem boost', () => {
    const sla = calculateSla('FREE', 'caixa', 'critical');
    expect(sla.priorityBoost).toBe(false);
  });

  it('BASIC nunca tem boost', () => {
    const sla = calculateSla('BASIC', 'pagamento', 'critical');
    expect(sla.priorityBoost).toBe(false);
  });
});

// ─── evaluateFirstResponse ────────────────────────────────────────────────────

describe('evaluateFirstResponse', () => {
  it('respondido dentro do prazo → first_response_met', () => {
    const due = hoursFromNow(1);
    const respondedAt = hoursAgo(0.1);
    expect(evaluateFirstResponse(respondedAt, due)).toBe('first_response_met');
  });

  it('respondido após o prazo → first_response_breached', () => {
    const due = hoursAgo(1);
    const respondedAt = new Date();
    expect(evaluateFirstResponse(respondedAt, due)).toBe('first_response_breached');
  });

  it('respondido exatamente no prazo → first_response_met', () => {
    const due = new Date();
    expect(evaluateFirstResponse(due, due)).toBe('first_response_met');
  });
});

// ─── evaluateResolution ───────────────────────────────────────────────────────

describe('evaluateResolution', () => {
  it('resolvido dentro do prazo → resolution_met', () => {
    const due = hoursFromNow(2);
    const resolvedAt = new Date();
    expect(evaluateResolution(resolvedAt, due)).toBe('resolution_met');
  });

  it('resolvido após o prazo → resolution_breached', () => {
    const due = hoursAgo(2);
    const resolvedAt = new Date();
    expect(evaluateResolution(resolvedAt, due)).toBe('resolution_breached');
  });
});

// ─── isSlaBreached / isSlaWarning ─────────────────────────────────────────────

describe('isSlaBreached', () => {
  it('dueAt no passado → violado', () => {
    expect(isSlaBreached(hoursAgo(1))).toBe(true);
  });

  it('dueAt no futuro → não violado', () => {
    expect(isSlaBreached(hoursFromNow(1))).toBe(false);
  });
});

describe('isSlaWarning', () => {
  it('dueAt dentro de 1h → warning', () => {
    expect(isSlaWarning(hoursFromNow(0.5))).toBe(true);
  });

  it('dueAt em 5h → sem warning (padrão 2h)', () => {
    expect(isSlaWarning(hoursFromNow(5))).toBe(false);
  });

  it('dueAt já passou → não é warning (é breach)', () => {
    expect(isSlaWarning(hoursAgo(1))).toBe(false);
  });
});

// ─── getSlaPolicy ─────────────────────────────────────────────────────────────

describe('getSlaPolicy', () => {
  it('retorna política correta para ENTERPRISE', () => {
    const policy = getSlaPolicy('ENTERPRISE');
    expect(policy.supportTier).toBe('enterprise');
    expect(policy.firstResponseHours).toBe(2);
  });

  it('retorna FREE para planCode desconhecido', () => {
    const policy = getSlaPolicy('UNKNOWN_PLAN');
    expect(policy.planCode).toBe('FREE');
  });
});
