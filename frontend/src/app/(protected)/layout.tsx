// src/app/(protected)/layout.tsx (Versão Final)
import { AuthGuard } from '@/components/auth/AuthGuard';
import { DashboardLayout } from '@/layouts/DashboardLayout';
import { PlanLimitToast } from '@/components/plan/PlanLimitToast';
import { GuidedHelpProvider } from '@/components/help/GuidedHelpContext';
import { GuidedHelpOverlay } from '@/components/help/GuidedHelpOverlay';
import { GuidedHelpInvite } from '@/components/help/GuidedHelpInvite';

export default function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AuthGuard>
      <GuidedHelpProvider>
        <DashboardLayout>
          <PlanLimitToast />
          {children}
        </DashboardLayout>
        <GuidedHelpOverlay />
        <GuidedHelpInvite />
      </GuidedHelpProvider>
    </AuthGuard>
  );
}