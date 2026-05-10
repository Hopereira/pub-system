'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, ChevronLeft, ChevronRight, SkipForward } from 'lucide-react';
import { useGuidedHelp } from './GuidedHelpContext';

const PADDING = 8;
const TOOLTIP_H_APPROX = 180;

/**
 * Calcula a posição do tooltip em coordenadas do VIEWPORT (position:fixed).
 * targetRect.top/left já incluem scrollY/scrollX (coordenadas da página),
 * por isso subtraímos o scroll para obter a posição relativa ao viewport.
 * Funciona em mobile, tablet e desktop.
 */
function computeTooltipPosition(
  targetRect: { top: number; left: number; width: number; height: number },
  position: 'top' | 'bottom' | 'left' | 'right',
): React.CSSProperties {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
  const scrollY = typeof window !== 'undefined' ? window.scrollY : 0;
  const scrollX = typeof window !== 'undefined' ? window.scrollX : 0;

  // Converte coordenadas da página para viewport
  const viewTop = targetRect.top - scrollY;
  const viewLeft = targetRect.left - scrollX;

  // Largura do tooltip: máx 320px, mín para caber na tela com margem
  const tooltipW = Math.min(320, vw - 16);

  let top: number;
  let left: number;

  switch (position) {
    case 'bottom':
      top = viewTop + targetRect.height + PADDING;
      left = viewLeft;
      break;
    case 'top':
      top = viewTop - TOOLTIP_H_APPROX - PADDING;
      left = viewLeft;
      break;
    case 'left':
      top = viewTop;
      left = viewLeft - tooltipW - PADDING;
      break;
    case 'right':
    default:
      top = viewTop;
      left = viewLeft + targetRect.width + PADDING;
      break;
  }

  // Clamping horizontal: nunca sai da tela
  left = Math.max(8, Math.min(left, vw - tooltipW - 8));

  // Clamping vertical: se sair pelo topo, coloca abaixo; se sair pelo rodapé, coloca acima
  if (top < 8) top = viewTop + targetRect.height + PADDING;
  if (top + TOOLTIP_H_APPROX > vh - 8) top = Math.max(8, viewTop - TOOLTIP_H_APPROX - PADDING);

  return { position: 'fixed', top, left, width: tooltipW };
}

export function GuidedHelpOverlay() {
  const {
    isOpen,
    currentStep,
    targetRect,
    currentStepIndex,
    totalSteps,
    nextStep,
    prevStep,
    cancelTour,
    closeTour,
  } = useGuidedHelp();

  const tooltipRef = useRef<HTMLDivElement>(null);
  // BUG3: portal só pode ser montado no client
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancelTour();
      if (e.key === 'ArrowRight') nextStep();
      if (e.key === 'ArrowLeft') prevStep();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, nextStep, prevStep, cancelTour]);

  if (!mounted || !isOpen || !currentStep) return null;

  const isLast = currentStepIndex === totalSteps - 1;
  const isFirst = currentStepIndex === 0;

  // Highlight: position:absolute (coordenadas da página inteira, inclui scroll)
  // Isso garante que o highlight cubra o elemento mesmo após scroll
  const highlightStyle: React.CSSProperties = targetRect
    ? {
        position: 'absolute',
        top: targetRect.top - PADDING,
        left: targetRect.left - PADDING,
        width: targetRect.width + PADDING * 2,
        height: targetRect.height + PADDING * 2,
        borderRadius: 8,
        boxShadow: '0 0 0 9999px rgba(0,0,0,0.55)',
        border: '2px solid #f59e0b',
        pointerEvents: 'none',
        zIndex: 9998,
        transition: 'all 0.3s ease',
      }
    : {
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.55)',
        pointerEvents: 'none',
        zIndex: 9998,
      };

  // Tooltip: position:fixed (coordenadas do viewport) — não é afetado pelo scroll
  const tooltipStyle: React.CSSProperties =
    targetRect
      ? {
          ...computeTooltipPosition(targetRect, currentStep.position),
          zIndex: 9999,
        }
      : {
          position: 'fixed',
          bottom: 32,
          left: '50%',
          transform: 'translateX(-50%)',
          width: Math.min(320, (typeof window !== 'undefined' ? window.innerWidth : 360) - 16),
          zIndex: 9999,
        };

  // BUG3: renderiza no document.body via portal, garantindo que position:absolute
  // seja relativo ao documento e não a um ancestor com overflow:hidden
  return createPortal(
    <>
      {/* Scrim + highlight */}
      <div style={highlightStyle} aria-hidden="true" />

      {/* Tooltip card */}
      <div
        ref={tooltipRef}
        style={tooltipStyle}
        role="dialog"
        aria-modal="false"
        aria-label={`Ajuda: ${currentStep.title}`}
        className="bg-white dark:bg-gray-900 rounded-xl shadow-2xl border border-amber-400 overflow-hidden"
      >
        {/* Header */}
        <div className="bg-amber-500 px-4 py-3 flex items-center justify-between">
          <span className="text-xs font-semibold text-black/70">
            Etapa {currentStepIndex + 1} de {totalSteps}
          </span>
          <button
            onClick={cancelTour}
            aria-label="Fechar ajuda"
            className="text-black/70 hover:text-black transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Progress bar */}
        <div className="w-full h-1 bg-amber-100 dark:bg-gray-700">
          <div
            className="h-1 bg-amber-500 transition-all"
            style={{ width: `${((currentStepIndex + 1) / totalSteps) * 100}%` }}
          />
        </div>

        {/* Body */}
        <div className="px-4 py-4">
          <h3 className="font-bold text-gray-900 dark:text-white text-base mb-1.5">
            {currentStep.title}
          </h3>
          <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed">
            {currentStep.description}
          </p>
        </div>

        {/* Footer */}
        <div className="px-4 pb-4 flex items-center justify-between gap-2">
          <button
            onClick={cancelTour}
            className="text-xs text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 flex items-center gap-1 transition"
            aria-label="Pular tour"
          >
            <SkipForward className="h-3 w-3" />
            Pular
          </button>

          <div className="flex gap-2">
            {!isFirst && (
              <button
                onClick={prevStep}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 transition"
                aria-label="Etapa anterior"
              >
                <ChevronLeft className="h-4 w-4" />
                Anterior
              </button>
            )}
            {isLast ? (
              <button
                onClick={closeTour}
                className="flex items-center gap-1 px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-black font-semibold text-sm transition"
                aria-label="Concluir tour"
              >
                Concluir
              </button>
            ) : (
              <button
                onClick={nextStep}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-black font-semibold text-sm transition"
                aria-label="Próxima etapa"
              >
                Próximo
                <ChevronRight className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </>,
    document.body,
  );
}
