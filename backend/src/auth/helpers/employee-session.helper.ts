import { Cargo, ROLES_OPERACIONAIS } from '../../modulos/funcionario/enums/cargo.enum';

/** Duração máxima de sessão operacional após check-in: 8 horas */
export const OPERATIONAL_SESSION_DURATION_MS = 8 * 60 * 60 * 1000;

/** Código de erro retornado na resposta 401 quando a sessão operacional expira */
export const SESSION_EXPIRED_CODE = 'SESSION_EXPIRED_OPERATIONAL';

/**
 * Retorna true se o cargo pertence ao grupo operacional
 * (CAIXA, GARCOM, COZINHEIRO, COZINHA, BARTENDER).
 * ADMIN, GERENTE, SUPER_ADMIN retornam false.
 */
export function isOperationalCargo(cargo: string): boolean {
  return ROLES_OPERACIONAIS.includes(cargo as Cargo);
}

/**
 * Calcula quando a sessão operacional expira:
 * checkInAt + 8 horas.
 */
export function getEmployeeSessionExpiresAt(checkInAt: Date): Date {
  return new Date(checkInAt.getTime() + OPERATIONAL_SESSION_DURATION_MS);
}

/**
 * Retorna true se já passaram mais de 8 horas desde o check-in.
 */
export function isEmployeeSessionExpired(checkInAt: Date): boolean {
  return Date.now() > getEmployeeSessionExpiresAt(checkInAt).getTime();
}
