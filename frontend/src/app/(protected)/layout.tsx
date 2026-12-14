// src/app/(protected)/layout.tsx (Versão Final)
import { AuthGuard } from '@/components/auth/AuthGuard';
import { DashboardLayout } from '@/layouts/DashboardLayout';
import { PlanLimitToast } from '@/components/plan/PlanLimitToast';
import { GuidedHelpProvider } from '@/components/help/GuidedHelpContext';
import { GuidedHelpOverlay } from '@/components/help/GuidedHelpOverlay';
import { GuidedHelpInvite } from '@/components/help/GuidedHelpInvite';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { ErrorMonitoringInit } from '@/components/ErrorMonitoringInit';
import { LegalReacceptGate } from '@/components/legal/LegalReacceptGate';

export default function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AuthGuard>
      <ErrorMonitoringInit />
      <GuidedHelpProvider>
        <DashboardLayout>
          <PlanLimitToast />
          <ErrorBoundary>
            <LegalReacceptGate>{children}</LegalReacceptGate>
          </ErrorBoundary>
        </DashboardLayout>
        <GuidedHelpOverlay />
        <GuidedHelpInvite />
      </GuidedHelpProvider>
    </AuthGuard>
  );
}

