'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

export interface HelpStep {
  id: string;
  route: string;
  selector: string;
  title: string;
  description: string;
  position: 'top' | 'bottom' | 'left' | 'right';
  priority: 'P0' | 'P1' | 'P2' | 'P3' | 'MODULE_TOUR';
  roles: string[];
}

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface GuidedHelpContextValue {
  isEnabled: boolean;
  isOpen: boolean;
  currentStepIndex: number;
  steps: HelpStep[];
  currentStep: HelpStep | null;
  targetRect: TargetRect | null;
  totalSteps: number;
  enableHelp: () => void;
  disableHelp: () => void;
  toggleHelp: () => void;
  startTour: (stepsToRun?: HelpStep[]) => void;
  closeTour: () => void;
  nextStep: () => void;
  prevStep: () => void;
  skipTour: () => void;
  cancelTour: () => void;
  setSteps: (steps: HelpStep[]) => void;
  hasCompletedInitialTour: boolean;
  hasDismissed: boolean;
  dismissInvite: (permanent?: boolean) => void;
  showInvite: boolean;
}

const GuidedHelpContext = createContext<GuidedHelpContextValue | null>(null);

const LS_ENABLED = 'pubsystem.guidedHelp.enabled';
const LS_COMPLETED = 'pubsystem.guidedHelp.completedInitialTour';
const LS_DISMISSED = 'pubsystem.guidedHelp.dismissed';
const LS_VERSION = 'pubsystem.guidedHelp.version';
const CURRENT_VERSION = '1';

function safeGetLS(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try { return localStorage.getItem(key); } catch { return null; }
}
function safeSetLS(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try { localStorage.setItem(key, value); } catch { /* noop */ }
}

export function GuidedHelpProvider({ children }: { children: React.ReactNode }) {
  const [isEnabled, setIsEnabled] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [steps, setSteps] = useState<HelpStep[]>([]);
  const [activeSteps, setActiveSteps] = useState<HelpStep[]>([]);
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);
  const [hasCompletedInitialTour, setHasCompletedInitialTour] = useState(false);
  const [hasDismissed, setHasDismissed] = useState(false);
  const [showInvite, setShowInvite] = useState(false);

  useEffect(() => {
    const enabled = safeGetLS(LS_ENABLED) === 'true';
    const completed = safeGetLS(LS_COMPLETED) === 'true';
    const dismissed = safeGetLS(LS_DISMISSED) === 'true';
    const version = safeGetLS(LS_VERSION);

    if (version !== CURRENT_VERSION) {
      safeSetLS(LS_VERSION, CURRENT_VERSION);
    }

    setIsEnabled(enabled);
    setHasCompletedInitialTour(completed);
    setHasDismissed(dismissed);

    if (!completed && !dismissed) {
      const timer = setTimeout(() => setShowInvite(true), 1500);
      return () => clearTimeout(timer);
    }
  }, []);

  const measureTarget = useCallback((selector: string) => {
    if (typeof window === 'undefined') return;
    const el = document.querySelector(`[data-help-id="${selector}"]`) as HTMLElement | null;
    if (!el) {
      setTargetRect(null);
      return;
    }
    // Scroll primeiro, depois re-mede após a animação terminar
    // Garante posição correta em mobile/tablet onde o scroll é mais lento
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => {
      const rect = el.getBoundingClientRect();
      setTargetRect({
        top: rect.top + window.scrollY,
        left: rect.left + window.scrollX,
        width: rect.width,
        height: rect.height,
      });
    }, 400);
  }, []);

  useEffect(() => {
    if (!isOpen || activeSteps.length === 0) return;
    const step = activeSteps[currentStepIndex];
    if (!step) return;

    const timer = setTimeout(() => measureTarget(step.selector), 50);
    return () => clearTimeout(timer);
  }, [isOpen, currentStepIndex, activeSteps, measureTarget]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleResize = () => {
      if (!isOpen || activeSteps.length === 0) return;
      const step = activeSteps[currentStepIndex];
      if (step) measureTarget(step.selector);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isOpen, currentStepIndex, activeSteps, measureTarget]);

  const enableHelp = useCallback(() => {
    setIsEnabled(true);
    safeSetLS(LS_ENABLED, 'true');
  }, []);

  const disableHelp = useCallback(() => {
    setIsEnabled(false);
    safeSetLS(LS_ENABLED, 'false');
    setIsOpen(false);
  }, []);

  const toggleHelp = useCallback(() => {
    setIsEnabled(prev => {
      const next = !prev;
      safeSetLS(LS_ENABLED, String(next));
      if (!next) setIsOpen(false);
      return next;
    });
  }, []);

  const startTour = useCallback((stepsToRun?: HelpStep[]) => {
    const toRun = stepsToRun ?? steps;
    if (toRun.length === 0) return;
    setActiveSteps(toRun);
    setCurrentStepIndex(0);
    setIsOpen(true);
    setShowInvite(false);
  }, [steps]);

  const closeTour = useCallback(() => {
    setIsOpen(false);
    setTargetRect(null);
    // MODULE_TOUR não altera completedInitialTour
    if (activeSteps[0]?.priority !== 'MODULE_TOUR') {
      safeSetLS(LS_COMPLETED, 'true');
      setHasCompletedInitialTour(true);
    }
  }, [activeSteps]);

  const skipTour = useCallback(() => {
    setIsOpen(false);
    setTargetRect(null);
    safeSetLS(LS_DISMISSED, 'true');
    setHasDismissed(true);
    setShowInvite(false);
  }, []);

  const cancelTour = useCallback(() => {
    setIsOpen(false);
    setTargetRect(null);
  }, []);

  const nextStep = useCallback(() => {
    setCurrentStepIndex(prev => {
      const next = prev + 1;
      if (next >= activeSteps.length) {
        setIsOpen(false);
        setTargetRect(null);
        // MODULE_TOUR não altera completedInitialTour
        if (activeSteps[0]?.priority !== 'MODULE_TOUR') {
          safeSetLS(LS_COMPLETED, 'true');
          setHasCompletedInitialTour(true);
        }
        return prev;
      }
      return next;
    });
  }, [activeSteps]);

  const prevStep = useCallback(() => {
    setCurrentStepIndex(prev => Math.max(0, prev - 1));
  }, []);

  const dismissInvite = useCallback((permanent = false) => {
    setShowInvite(false);
    if (permanent) {
      safeSetLS(LS_DISMISSED, 'true');
      setHasDismissed(true);
    }
  }, []);

  const currentStep = isOpen && activeSteps.length > 0 ? (activeSteps[currentStepIndex] ?? null) : null;

  const value: GuidedHelpContextValue = {
    isEnabled,
    isOpen,
    currentStepIndex,
    steps,
    currentStep,
    targetRect,
    totalSteps: activeSteps.length,
    enableHelp,
    disableHelp,
    toggleHelp,
    startTour,
    closeTour,
    nextStep,
    prevStep,
    skipTour,
    cancelTour,
    setSteps,
    hasCompletedInitialTour,
    hasDismissed,
    dismissInvite,
    showInvite,
  };

  return (
    <GuidedHelpContext.Provider value={value}>
      {children}
    </GuidedHelpContext.Provider>
  );
}

export function useGuidedHelp(): GuidedHelpContextValue {
  const ctx = useContext(GuidedHelpContext);
  if (!ctx) throw new Error('useGuidedHelp must be used inside GuidedHelpProvider');
  return ctx;
}
