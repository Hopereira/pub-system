import type { User, UserRole } from '@/types/auth';

type RouteUser = Pick<User, 'cargo' | 'role' | 'ambienteId'>;

export const GARCOM_ROUTE_ROLES: UserRole[] = ['GARCOM', 'ADMIN', 'GERENTE'];

export function getGarcomDeniedRedirect(user?: RouteUser | null): string {
  const role = user?.cargo || user?.role;

  switch (role) {
    case 'SUPER_ADMIN':
      return '/super-admin';
    case 'ADMIN':
    case 'GERENTE':
      return '/dashboard';
    case 'CAIXA':
      return '/caixa';
    case 'COZINHEIRO':
    case 'COZINHA':
    case 'BARTENDER':
      return user?.ambienteId ? `/dashboard/operacional/${user.ambienteId}` : '/cozinha';
    case 'GARCOM':
      return '/garcom';
    default:
      return '/login';
  }
}
