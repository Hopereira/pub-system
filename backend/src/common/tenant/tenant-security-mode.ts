import { Logger } from '@nestjs/common';

/**
 * Modos de segurança multi-tenant — progressão controlada.
 *
 * legacy (padrão seguro):
 *   - Filtros ORM por tenant_id continuam como sempre.
 *   - Nenhum contexto SQL é configurado.
 *   - Comportamento idêntico ao sistema antes desta fase.
 *
 * hybrid:
 *   - Mantém filtros ORM por tenant_id.
 *   - Tenta configurar SET app.current_tenant = '<tenantId>' na sessão PostgreSQL.
 *   - Registra WARN quando contexto tenant está ausente em rotas protegidas.
 *   - NUNCA bloqueia — apenas diagnóstico.
 *
 * strict:
 *   - Reservado para uso futuro.
 *   - Exige TENANT_SECURITY_MODE=strict explícito + TENANT_SECURITY_STRICT_CONFIRM=true.
 *   - Não ativar em produção sem validação completa de policies RLS.
 *   - Esta implementação registra aviso e cai para hybrid sem bloquear.
 */
export enum TenantSecurityMode {
  LEGACY = 'legacy',
  HYBRID = 'hybrid',
  STRICT = 'strict',
}

const _logger = new Logger('TenantSecurityMode');

let _cachedMode: TenantSecurityMode | null = null;

/**
 * Retorna o modo de segurança multi-tenant ativo.
 *
 * Lê TENANT_SECURITY_MODE do process.env (não usa ConfigService para ser
 * acessível fora do DI container, ex: testes e bootstraps).
 *
 * Regra de segurança:
 * - Default: legacy (nunca muda comportamento sem configuração explícita)
 * - strict só é ativado se TENANT_SECURITY_MODE=strict E
 *   TENANT_SECURITY_STRICT_CONFIRM=true
 */
export function getTenantSecurityMode(): TenantSecurityMode {
  if (_cachedMode !== null) return _cachedMode;

  const raw = (process.env.TENANT_SECURITY_MODE ?? 'legacy').toLowerCase().trim();

  let mode: TenantSecurityMode;

  switch (raw) {
    case 'hybrid':
      mode = TenantSecurityMode.HYBRID;
      _logger.log('🔶 TENANT_SECURITY_MODE=hybrid — diagnóstico ativo, sem bloqueio');
      break;

    case 'strict': {
      const confirmed = process.env.TENANT_SECURITY_STRICT_CONFIRM === 'true';
      if (!confirmed) {
        _logger.warn(
          '⚠️ TENANT_SECURITY_MODE=strict requer TENANT_SECURITY_STRICT_CONFIRM=true. ' +
          'Caindo para hybrid.',
        );
        mode = TenantSecurityMode.HYBRID;
      } else {
        _logger.warn(
          '🔴 TENANT_SECURITY_MODE=strict ATIVO — NÃO usar em produção sem validação completa de RLS.',
        );
        mode = TenantSecurityMode.STRICT;
      }
      break;
    }

    default:
      mode = TenantSecurityMode.LEGACY;
      _logger.log('🟢 TENANT_SECURITY_MODE=legacy — comportamento padrão inalterado');
  }

  _cachedMode = mode;
  return mode;
}

/**
 * Reset do cache — usado apenas em testes.
 */
export function _resetTenantSecurityModeCache(): void {
  _cachedMode = null;
}

/**
 * Verifica se o modo atual é pelo menos o modo informado.
 * Útil para guards e middlewares que precisam condicionar comportamento.
 *
 * Escala: legacy < hybrid < strict
 */
export function isTenantSecurityModeAtLeast(mode: TenantSecurityMode): boolean {
  const order: Record<TenantSecurityMode, number> = {
    [TenantSecurityMode.LEGACY]: 0,
    [TenantSecurityMode.HYBRID]: 1,
    [TenantSecurityMode.STRICT]: 2,
  };
  return order[getTenantSecurityMode()] >= order[mode];
}
