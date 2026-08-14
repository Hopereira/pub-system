'use client';

import type { ReactNode } from 'react';
import { RoleGuard } from '@/components/guards/RoleGuard';
import { useAuth } from '@/context/AuthContext';
import { GARCOM_ROUTE_ROLES, getGarcomDeniedRedirect } from './routeAccess';

export function GarcomRouteGuard({ children }: { children: ReactNode }) {
  const { user } = useAuth();

  return (
    <RoleGuard
      allowedRoles={GARCOM_ROUTE_ROLES}
      redirectTo={user ? getGarcomDeniedRedirect(user) : undefined}
      showAccessDenied={false}
    >
      {children}
    </RoleGuard>
  );
}
