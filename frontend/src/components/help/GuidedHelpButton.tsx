'use client';

import React, { useState, useRef, useEffect } from 'react';
import { HelpCircle, Map, BookOpen, ClipboardCheck, RotateCcw, ChevronDown } from 'lucide-react';
import { useGuidedHelp } from './GuidedHelpContext';
import { useAuth } from '@/context/AuthContext';
import { usePathname } from 'next/navigation';
import type { HelpStep } from './GuidedHelpContext';
import { p0TourSteps, getStepsForRoute, getModuleTourSteps } from '@/help/tenantAdminHelpSteps';
import { canSeeTenantAdminHelp } from '@/types/auth';

export function GuidedHelpButton() {
  const { isEnabled, toggleHelp, startTour, cancelTour, isOpen, setSteps, enableHelp } = useGuidedHelp();
  const { user } = useAuth();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  if (!canSeeTenantAdminHelp(user)) return null;
  const cargo = String(user!.cargo || user!.role || '').toUpperCase();

  const closeMenu = () => setOpen(false);

  const handleModuleTour = () => {
    closeMenu();
    if (isOpen) cancelTour();
    const steps = getModuleTourSteps(cargo);
    if (steps.length === 0) return;
    enableHelp();
    setSteps(steps);
    startTour(steps);
  };

  const handleHowToUse = () => {
    closeMenu();
    if (isOpen) cancelTour();
    const steps = getStepsForRoute(pathname, cargo);
    if (steps.length === 0) return;
    enableHelp();
    setSteps(steps);
    startTour(steps);
  };

  const handleChecklist = () => {
    closeMenu();
    window.dispatchEvent(new CustomEvent('checklist:reopen'));
  };

  const handleInitialTour = () => {
    closeMenu();
    if (isOpen) cancelTour();
    if (!isEnabled) toggleHelp();
    const userSteps = p0TourSteps.filter((s: HelpStep) => s.roles.includes(cargo));
    setSteps(userSteps);
    startTour(userSteps);
  };

  const stepsForRoute = getStepsForRoute(pathname, cargo);
  const hasRouteSteps = stepsForRoute.length > 0;

  return (
    <div ref={menuRef} className="relative">
      <button
        onClick={() => setOpen(prev => !prev)}
        aria-label="Menu de ajuda"
        aria-expanded={open}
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
        <ChevronDown className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-1.5 w-56 rounded-xl border bg-white dark:bg-gray-900 shadow-xl z-[9995] overflow-hidden animate-in slide-in-from-top-2 duration-150">
          <div className="px-3 py-2 border-b">
            <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider">Ajuda</p>
          </div>

          <button
            onClick={handleModuleTour}
            className="w-full flex items-center gap-3 px-4 py-3 text-sm text-gray-700 dark:text-gray-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 hover:text-amber-700 dark:hover:text-amber-400 transition-colors text-left"
          >
            <Map className="h-4 w-4 shrink-0 text-amber-500" />
            <div>
              <p className="font-medium leading-tight">Conhecer módulos do sistema</p>
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">Tour pelo menu lateral</p>
            </div>
          </button>

          <button
            onClick={handleHowToUse}
            disabled={!hasRouteSteps}
            className="w-full flex items-center gap-3 px-4 py-3 text-sm text-gray-700 dark:text-gray-300 hover:bg-blue-50 dark:hover:bg-blue-950/30 hover:text-blue-700 dark:hover:text-blue-400 transition-colors text-left disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <BookOpen className="h-4 w-4 shrink-0 text-blue-500" />
            <div>
              <p className="font-medium leading-tight">Como usar esta tela?</p>
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">
                {hasRouteSteps ? 'Guia detalhado desta página' : 'Não disponível nesta tela'}
              </p>
            </div>
          </button>

          <button
            onClick={handleChecklist}
            className="w-full flex items-center gap-3 px-4 py-3 text-sm text-gray-700 dark:text-gray-300 hover:bg-green-50 dark:hover:bg-green-950/30 hover:text-green-700 dark:hover:text-green-400 transition-colors text-left"
          >
            <ClipboardCheck className="h-4 w-4 shrink-0 text-green-500" />
            <div>
              <p className="font-medium leading-tight">Checklist de configuração</p>
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">Retomar passos de implantação</p>
            </div>
          </button>

          <div className="border-t">
            <button
              onClick={handleInitialTour}
              className="w-full flex items-center gap-3 px-4 py-3 text-sm text-gray-500 dark:text-gray-500 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors text-left"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" />
              <p className="text-xs leading-tight">Reiniciar tour inicial</p>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
