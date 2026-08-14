'use client';

import type { ReactNode } from 'react';
import { RoleGuard } from '@/components/guards/RoleGuard';
import { useAuth } from '@/context/AuthContext';
import { GARCOM_ROUTE_ROLES, getGarcomDeniedRedirect } from './routeAccess';
import type { UserRole } from '@/types/auth';

type GarcomRouteGuardProps = {
  allowedRoles?: UserRole[];
  children: ReactNode;
};

export function GarcomRouteGuard({
  allowedRoles = GARCOM_ROUTE_ROLES,
  children,
}: GarcomRouteGuardProps) {
  const { user } = useAuth();

  return (
    <RoleGuard
      allowedRoles={allowedRoles}
      redirectTo={user ? getGarcomDeniedRedirect(user) : undefined}
      showAccessDenied={false}
    >
      {children}
    </RoleGuard>
  );
}
