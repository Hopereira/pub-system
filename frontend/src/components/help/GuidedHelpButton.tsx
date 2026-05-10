'use client';

import React from 'react';
import { HelpCircle } from 'lucide-react';
import { useGuidedHelp } from './GuidedHelpContext';
import { useAuth } from '@/context/AuthContext';

import type { HelpStep } from './GuidedHelpContext';
import { p0TourSteps } from '@/help/tenantAdminHelpSteps';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';

const ALLOWED_ROLES = ['ADMIN', 'GERENTE'];

export function GuidedHelpButton() {
  const { isEnabled, toggleHelp, startTour, skipTour, isOpen, setSteps } = useGuidedHelp();
  const { user } = useAuth();

  if (!user || !ALLOWED_ROLES.includes(user.cargo)) return null;

  const handleClick = () => {
    if (isOpen) {
      // Tour aberto: clicar no botão fecha o tour (não desliga a ajuda)
      skipTour();
      return;
    }
    if (!isEnabled) {
      toggleHelp();
    }
    const userSteps = p0TourSteps.filter((s: HelpStep) => s.roles.includes(user.cargo));
    setSteps(userSteps);
    startTour(userSteps);
  };

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            onClick={handleClick}
            aria-label={isEnabled ? 'Ajuda ativa — clique para iniciar o tour' : 'Ativar ajuda guiada'}
            data-help-id="help-toggle-button"
            className={`
              flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-all
              ${isEnabled
                ? 'bg-amber-500 text-black hover:bg-amber-600'
                : 'border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
              }
            `}
          >
            <HelpCircle className="h-4 w-4" />
            <span className="hidden sm:inline">Ajuda</span>
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          {isEnabled ? 'Iniciar tour guiado' : 'Ativar ajuda guiada'}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
