export const RLS_READINESS_TENANT_TABLES = Object.freeze([
  'funcionarios', 'empresas', 'ambientes', 'mesas', 'produtos', 'clientes',
  'comandas', 'comanda_agregados', 'pedidos', 'itens_pedido', 'retiradas_itens',
  'eventos', 'paginas_evento', 'pontos_entrega', 'avaliacoes', 'medalhas',
  'medalhas_garcons', 'turnos_funcionario', 'aberturas_caixa',
  'fechamentos_caixa', 'sangrias', 'movimentacoes_caixa', 'audit_logs',
  'refresh_tokens', 'layouts_estabelecimento', 'legal_acceptances',
]);

export type RlsReadinessStatus = 'OK' | 'WARN' | 'FAIL';

export interface RlsReadinessState {
  hasTenantColumn: boolean;
  rlsEnabled: boolean;
  hasPolicy: boolean;
  forceRls: boolean;
}

export interface RlsReadinessClassification {
  status: RlsReadinessStatus;
  detail: 'NO_TENANT_ID' | 'RLS_NO_POLICY' | 'FORCE' | 'ENABLED_NOT_FORCED' | 'MONITOR_MODE';
}

export function classifyRlsReadiness(state: RlsReadinessState): RlsReadinessClassification {
  if (!state.hasTenantColumn) return { status: 'WARN', detail: 'NO_TENANT_ID' };
  if (state.rlsEnabled && !state.hasPolicy) return { status: 'FAIL', detail: 'RLS_NO_POLICY' };
  if (state.rlsEnabled && state.forceRls) return { status: 'OK', detail: 'FORCE' };
  if (state.rlsEnabled) return { status: 'WARN', detail: 'ENABLED_NOT_FORCED' };
  return { status: 'WARN', detail: 'MONITOR_MODE' };
}

