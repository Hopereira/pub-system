// Roles disponíveis no sistema
// COZINHA é alias legado de COZINHEIRO — banco pode retornar qualquer um dos dois (Fase 4)
export type UserRole = 'SUPER_ADMIN' | 'ADMIN' | 'GERENTE' | 'CAIXA' | 'GARCOM' | 'COZINHEIRO' | 'COZINHA' | 'BARTENDER';

// Usuário decodificado do JWT
export interface User {
  id: string;
  email: string;
  nome: string;
  cargo: UserRole; // Backend usa 'cargo' não 'role'
  role: UserRole; // Alias para compatibilidade
  empresaId: string;
  ambienteId?: string; // Ambiente específico para cozinheiros
  telefone?: string;
  endereco?: string;
  fotoUrl?: string;
  iat?: number;
  exp?: number;
}

// Credenciais de login
export interface LoginCredentials {
  email: string;
  senha: string;
  tenantSlug?: string;
}

// Resposta do login
export interface LoginResponse {
  access_token: string;
}

/**
 * Normaliza o cargo do usuário para o valor oficial.
 * COZINHA → COZINHEIRO (compatibilidade com registros legados no banco).
 * O backend já normaliza no JWT, mas esta função garante segurança no frontend
 * para tokens gerados antes da Fase 4.
 */
export const normalizeCargo = (cargo: UserRole): UserRole => {
  if (cargo === 'COZINHA') return 'COZINHEIRO';
  return cargo;
};

// Helper para verificar permissões
export const hasRole = (user: User | null, roles: UserRole[]): boolean => {
  if (!user) return false;
  // Verifica tanto 'cargo' (backend) quanto 'role' (compatibilidade)
  const rawRole = user.cargo || user.role;
  const userRole = normalizeCargo(rawRole);
  // SUPER_ADMIN tem acesso a TUDO
  if (userRole === 'SUPER_ADMIN') return true;
  // Normaliza também os roles esperados para comparação uniforme
  return roles.some((r) => normalizeCargo(r) === userRole);
};

// Helper para verificar se é role de preparo
export const isPreparoRole = (user: User | null): boolean => {
  return hasRole(user, ['COZINHEIRO', 'COZINHA', 'BARTENDER']);
};

// Helper para verificar se é role gerencial
export const isGerencialRole = (user: User | null): boolean => {
  return hasRole(user, ['ADMIN', 'GERENTE']);
};

/**
 * Verifica se o usuário pode ver a ajuda admin do tenant.
 * Usa cargo com fallback para role, normaliza para uppercase.
 * SUPER_ADMIN fora do contexto tenant retorna false.
 */
export const canSeeTenantAdminHelp = (user: User | null): boolean => {
  if (!user) return false;
  const raw = user.cargo || user.role || '';
  const normalized = String(raw).toUpperCase();
  if (normalized === 'SUPER_ADMIN') return false;
  return normalized === 'ADMIN' || normalized === 'GERENTE';
};
