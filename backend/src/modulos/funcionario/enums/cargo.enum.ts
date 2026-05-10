export enum Cargo {
  SUPER_ADMIN = 'SUPER_ADMIN',
  ADMIN = 'ADMIN',
  GERENTE = 'GERENTE', // Permissões gerenciais: relatórios, supervisão, sem config admin
  CAIXA = 'CAIXA',
  GARCOM = 'GARCOM',
  COZINHEIRO = 'COZINHEIRO',
  COZINHA = 'COZINHA', // Alias legado — banco pode retornar este valor (Fase 4)
  BARTENDER = 'BARTENDER',
}

/**
 * Normaliza o cargo do funcionário para o valor oficial.
 * COZINHA → COZINHEIRO (compatibilidade com registros legados no banco).
 *
 * Use esta função SEMPRE que ler cargo do banco ou do JWT.
 * Fase 5 (futura): após migration que converte COZINHA→COZINHEIRO no banco,
 * esta função se tornará identidade e poderá ser removida.
 */
export function normalizeCargo(cargo: string): Cargo {
  if (cargo === Cargo.COZINHA) return Cargo.COZINHEIRO;
  return cargo as Cargo;
}

/**
 * Hierarquia de permissões:
 * - SUPER_ADMIN: Acesso total à plataforma (multi-tenant)
 * - ADMIN: Acesso total ao tenant (configurações, funcionários, relatórios)
 * - GERENTE: Supervisão operacional (relatórios, pedidos, comandas, sem config)
 * - CAIXA: Operações de caixa e comandas
 * - GARCOM: Pedidos e atendimento
 * - COZINHEIRO/COZINHA/BARTENDER: Preparo de pedidos
 */
export const ROLES_GERENCIAIS = [Cargo.SUPER_ADMIN, Cargo.ADMIN, Cargo.GERENTE];
export const ROLES_OPERACIONAIS = [Cargo.CAIXA, Cargo.GARCOM, Cargo.COZINHEIRO, Cargo.COZINHA, Cargo.BARTENDER];
export const ROLES_PREPARO = [Cargo.COZINHEIRO, Cargo.COZINHA, Cargo.BARTENDER];
