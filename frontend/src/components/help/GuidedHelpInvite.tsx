'use client';

import React from 'react';
import { HelpCircle, X } from 'lucide-react';
import { useGuidedHelp } from './GuidedHelpContext';
import { useAuth } from '@/context/AuthContext';
import { p0TourSteps } from '@/help/tenantAdminHelpSteps';
import type { HelpStep } from './GuidedHelpContext';
import { canSeeTenantAdminHelp } from '@/types/auth';

export function GuidedHelpInvite() {
  const { showInvite, dismissInvite, startTour, enableHelp, setSteps } = useGuidedHelp();
  const { user } = useAuth();

  // SUPER_ADMIN e demais cargos operacionais não recebem convite de ajuda admin
  if (!showInvite || !canSeeTenantAdminHelp(user)) return null;
  const cargo = String(user!.cargo || user!.role || '').toUpperCase();

  const handleStart = () => {
    enableHelp();
    const userSteps = p0TourSteps.filter((s: HelpStep) => s.roles.includes(cargo));
    setSteps(userSteps);
    startTour(userSteps);
  };

  return (
    <div
      role="dialog"
      aria-label="Convite para tour guiado"
      className="
        fixed bottom-6 right-6 z-[9990]
        bg-white dark:bg-gray-900
        border border-amber-400
        rounded-2xl shadow-2xl
        p-5 w-80
        animate-in slide-in-from-bottom-4 duration-300
      "
    >
      <button
        onClick={() => dismissInvite(false)}
        aria-label="Fechar convite"
        className="absolute top-3 right-3 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition"
      >
        <X className="h-4 w-4" />
      </button>

      <div className="flex items-center gap-3 mb-3">
        <div className="p-2 rounded-full bg-amber-500/10 text-amber-500">
          <HelpCircle className="h-5 w-5" />
        </div>
        <h3 className="font-bold text-gray-900 dark:text-white text-sm">
          Quer fazer um tour rápido?
        </h3>
      </div>

      <p className="text-sm text-gray-500 dark:text-gray-400 mb-4 leading-relaxed">
        Conheça as principais áreas do sistema em poucos minutos. Você pode pular a qualquer momento.
      </p>

      <div className="flex flex-col gap-2">
        <button
          onClick={handleStart}
          className="w-full py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-black font-semibold text-sm transition"
        >
          Começar agora
        </button>
        <button
          onClick={() => dismissInvite(false)}
          className="w-full py-2 rounded-lg border border-gray-200 dark:border-gray-700 text-sm text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800 transition"
        >
          Depois
        </button>
        <button
          onClick={() => dismissInvite(true)}
          className="text-xs text-gray-400 hover:text-gray-500 transition text-center"
        >
          Não mostrar novamente
        </button>
      </div>
    </div>
  );
}
