'use client';

import React from 'react';
import { BookOpen } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useGuidedHelp } from './GuidedHelpContext';
import { useAuth } from '@/context/AuthContext';
import { getStepsForRoute } from '@/help/tenantAdminHelpSteps';
import { canSeeTenantAdminHelp } from '@/types/auth';

interface HowToUseButtonProps {
  className?: string;
}

export function HowToUseButton({ className = '' }: HowToUseButtonProps) {
  const pathname = usePathname();
  const { startTour, enableHelp, setSteps } = useGuidedHelp();
  const { user } = useAuth();

  if (!canSeeTenantAdminHelp(user)) return null;
  const cargo = String(user!.cargo || user!.role || '').toUpperCase();

  const stepsForRoute = getStepsForRoute(pathname, cargo);

  if (stepsForRoute.length === 0) {
    return (
      <span
        data-help-id="how-to-use-button"
        title="Guia desta tela ainda não disponível"
        className={`
          inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm
          text-gray-300 dark:text-gray-600 cursor-default select-none
          ${className}
        `}
      >
        <BookOpen className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Como usar esta tela?</span>
      </span>
    );
  }

  const handleClick = () => {
    enableHelp();
    setSteps(stepsForRoute);
    startTour(stepsForRoute);
  };

  return (
    <button
      onClick={handleClick}
      aria-label="Como usar esta tela"
      data-help-id="how-to-use-button"
      className={`
        inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm
        border border-gray-200 dark:border-gray-700
        text-gray-500 dark:text-gray-400
        hover:bg-gray-50 dark:hover:bg-gray-800
        hover:text-amber-600 dark:hover:text-amber-400
        transition-all
        ${className}
      `}
    >
      <BookOpen className="h-3.5 w-3.5" />
      <span className="hidden sm:inline">Como usar esta tela?</span>
    </button>
  );
}
