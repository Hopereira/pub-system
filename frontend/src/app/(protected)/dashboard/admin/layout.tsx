import { RoleGuard } from '@/components/guards/RoleGuard';

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RoleGuard allowedRoles={['ADMIN']} redirectTo="/dashboard">
      {children}
    </RoleGuard>
  );
}
