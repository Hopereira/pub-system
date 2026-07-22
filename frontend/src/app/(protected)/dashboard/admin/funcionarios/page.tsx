// Caminho: frontend/src/app/(protected)/dashboard/funcionarios/page.tsx 

import React from 'react';
import FuncionarioPageClient from '@/components/funcionarios/FuncionarioPageClient';
import { RoleGuard } from '@/components/guards/RoleGuard';


export default function FuncionariosPage() {
  return (
    <RoleGuard allowedRoles={['ADMIN']}>
      <FuncionarioPageClient />
    </RoleGuard>
  );
}
