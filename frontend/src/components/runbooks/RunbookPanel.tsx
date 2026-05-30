'use client';

import { useState } from 'react';
import {
  BookOpen, Copy, Check, ChevronDown, ChevronUp,
  AlertTriangle, Shield, Terminal, ArrowRight, ExternalLink,
} from 'lucide-react';
import {
  RunbookDefinition,
  RUNBOOK_SEVERITY_COLORS,
  RUNBOOK_CATEGORY_LABELS,
  DANGER_LEVEL_CONFIG,
} from '@/services/runbooksService';

interface RunbookPanelProps {
  runbook: RunbookDefinition;
  recommendedAction?: string | null;
  collapsed?: boolean;
}

export function RunbookPanel({ runbook, recommendedAction, collapsed: initialCollapsed = false }: RunbookPanelProps) {
  const [expanded, setExpanded] = useState(!initialCollapsed);
  const [copiedCommand, setCopiedCommand] = useState<string | null>(null);

  const copyCommand = async (command: string, label: string) => {
    try {
      await navigator.clipboard.writeText(command);
      setCopiedCommand(label);
      setTimeout(() => setCopiedCommand(null), 2000);
    } catch {
      // clipboard API may not be available
    }
  };

  return (
    <div className="rounded-lg border border-orange-200 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/20 overflow-hidden">
      {/* Header */}
      <button
        onClick={() => setExpanded((p) => !p)}
        className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-orange-100 dark:hover:bg-orange-900/30 transition-colors"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <BookOpen className="h-4 w-4 text-orange-500 shrink-0" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`text-xs font-bold px-1.5 py-0.5 rounded ${RUNBOOK_SEVERITY_COLORS[runbook.severity]}`}>
                {runbook.severity}
              </span>
              <span className="text-xs text-gray-500 dark:text-gray-400 font-medium">
                {RUNBOOK_CATEGORY_LABELS[runbook.category]}
              </span>
            </div>
            <p className="text-sm font-semibold text-gray-900 dark:text-white truncate mt-0.5">
              {runbook.title}
            </p>
          </div>
        </div>
        {expanded ? (
          <ChevronUp className="h-4 w-4 text-gray-400 shrink-0" />
        ) : (
          <ChevronDown className="h-4 w-4 text-gray-400 shrink-0" />
        )}
      </button>

      {expanded && (
        <div className="px-4 pb-4 space-y-4 border-t border-orange-200 dark:border-orange-800 pt-3">
          {/* Recommended action */}
          {recommendedAction && (
            <div className="flex items-start gap-2 p-3 bg-orange-100 dark:bg-orange-900/40 rounded-lg">
              <ArrowRight className="h-4 w-4 text-orange-600 dark:text-orange-400 shrink-0 mt-0.5" />
              <p className="text-sm text-orange-800 dark:text-orange-200 font-medium">{recommendedAction}</p>
            </div>
          )}

          {/* First checks */}
          {runbook.firstChecks.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-2 flex items-center gap-1">
                <Shield className="h-3.5 w-3.5" /> Primeiros checks
              </p>
              <ol className="space-y-1.5">
                {runbook.firstChecks.map((check, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                    <span className="shrink-0 w-5 h-5 rounded-full bg-gray-200 dark:bg-gray-700 text-xs flex items-center justify-center font-medium text-gray-600 dark:text-gray-400 mt-0.5">
                      {i + 1}
                    </span>
                    {check}
                  </li>
                ))}
              </ol>
            </div>
          )}

          {/* Recommended actions */}
          {runbook.recommendedActions.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-2 flex items-center gap-1">
                <AlertTriangle className="h-3.5 w-3.5" /> Ações recomendadas
              </p>
              <ul className="space-y-1.5">
                {runbook.recommendedActions.map((action, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                    <span className="shrink-0 w-1.5 h-1.5 rounded-full bg-orange-400 mt-2" />
                    {action}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Safe commands */}
          {runbook.safeCommands && runbook.safeCommands.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-2 flex items-center gap-1">
                <Terminal className="h-3.5 w-3.5" /> Comandos seguros
              </p>
              <div className="space-y-2">
                {runbook.safeCommands.map((cmd) => {
                  const cfg = DANGER_LEVEL_CONFIG[cmd.dangerLevel];
                  return (
                    <div
                      key={cmd.label}
                      className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-hidden"
                    >
                      <div className="flex items-center justify-between px-3 py-2 border-b border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-700/50">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-xs font-medium text-gray-700 dark:text-gray-300 truncate">{cmd.label}</span>
                          {cmd.requiresConfirmation && (
                            <span className="text-xs text-orange-500 shrink-0">⚠ confirmar antes</span>
                          )}
                        </div>
                        <span className={`text-xs shrink-0 ml-2 ${cfg.className}`}>{cfg.label}</span>
                      </div>
                      <div className="flex items-stretch">
                        <pre className="flex-1 px-3 py-2 text-xs font-mono text-gray-800 dark:text-gray-200 overflow-x-auto whitespace-pre-wrap break-all">
                          {cmd.command}
                        </pre>
                        <button
                          onClick={() => copyCommand(cmd.command, cmd.label)}
                          className="px-3 border-l border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors shrink-0"
                          title="Copiar comando"
                        >
                          {copiedCommand === cmd.label ? (
                            <Check className="h-4 w-4 text-green-500" />
                          ) : (
                            <Copy className="h-4 w-4 text-gray-400" />
                          )}
                        </button>
                      </div>
                      {cmd.dangerLevel === 'dangerous-manual-approval' && (
                        <div className="px-3 py-1.5 bg-red-50 dark:bg-red-950/30 border-t border-red-200 dark:border-red-900">
                          <p className="text-xs text-red-600 dark:text-red-400">
                            ⚠ Este comando requer aprovação manual. Não execute sem confirmar o impacto.
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Escalation */}
          {runbook.escalation.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-2">Quando escalar</p>
              <ul className="space-y-1">
                {runbook.escalation.map((step, i) => (
                  <li key={i} className="text-xs text-gray-600 dark:text-gray-400 flex items-start gap-1.5">
                    <span className="shrink-0">→</span>
                    {step}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Docs link */}
          {runbook.docsPath && (
            <div className="pt-1">
              <a
                href={`https://github.com/Hopereira/pub-system/blob/main/${runbook.docsPath}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400 hover:underline"
              >
                <ExternalLink className="h-3 w-3" /> Documentação completa
              </a>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
