'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
  CheckCircle2,
  Circle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  BookOpen,
  X,
  Loader2,
  Building2,
  Users,
  LayoutGrid,
  Table2,
  UtensilsCrossed,
  Link2,
  HardDriveDownload,
  Image,
  CreditCard,
  ClipboardCheck,
  LogIn,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { useTenantSetupChecklist } from '@/hooks/useTenantSetupChecklist';
import { useGuidedHelp } from './GuidedHelpContext';
import { getStepsForRoute } from '@/help/tenantAdminHelpSteps';
import { useAuth } from '@/context/AuthContext';

const ITEM_ICONS: Record<string, React.ElementType> = {
  empresa: Building2,
  funcionario: Users,
  ambiente_preparo: LayoutGrid,
  ambiente_atendimento: LayoutGrid,
  ambiente: LayoutGrid,
  mesa: Table2,
  produto: UtensilsCrossed,
  teste_login: LogIn,
  slug: Link2,
  backup: HardDriveDownload,
  midias: Image,
  caixa: CreditCard,
  pedido: ClipboardCheck,
};

export function TenantSetupChecklist() {
  const { user } = useAuth();
  const router = useRouter();
  const {
    items,
    completedCount,
    totalCount,
    loading,
    isDismissed,
    isExpanded,
    markManualDone,
    dismiss,
    expand,
    collapse,
    reopen,
  } = useTenantSetupChecklist();

  const { enableHelp, setSteps, startTour } = useGuidedHelp();

  useEffect(() => {
    const handler = () => reopen();
    window.addEventListener('checklist:reopen', handler);
    return () => window.removeEventListener('checklist:reopen', handler);
  }, [reopen]);

  if (!user || !['ADMIN', 'GERENTE'].includes(user.cargo)) return null;

  if (isDismissed) {
    return (
      <button
        onClick={reopen}
        title="Retomar checklist de configuração"
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm border border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800 transition-all self-start"
      >
        <ClipboardCheck className="h-4 w-4" />
        <span className="hidden sm:inline text-xs">Retomar configuração</span>
      </button>
    );
  }

  const progressPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const allDone = completedCount === totalCount;

  const handleHowTo = (helpRoute: string) => {
    const steps = getStepsForRoute(helpRoute, user.cargo);
    if (steps.length === 0) return;
    enableHelp();
    setSteps(steps);
    startTour(steps);
  };

  const handleOpen = (route: string) => {
    router.push(route);
  };

  return (
    <div className="rounded-xl border bg-card shadow-sm overflow-hidden">
      <button
        className="w-full flex items-center justify-between px-5 py-4 hover:bg-muted/40 transition-colors"
        onClick={isExpanded ? collapse : expand}
        aria-expanded={isExpanded}
      >
        <div className="flex items-center gap-3 min-w-0">
          {loading ? (
            <Loader2 className="h-5 w-5 text-muted-foreground shrink-0 animate-spin" />
          ) : allDone ? (
            <CheckCircle2 className="h-5 w-5 text-green-500 shrink-0" />
          ) : (
            <ClipboardCheck className="h-5 w-5 text-primary shrink-0" />
          )}
          <div className="text-left min-w-0">
            <p className="font-semibold text-sm leading-tight">Configure seu estabelecimento</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {loading ? 'Verificando...' : `${completedCount} de ${totalCount} concluídos`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 ml-4 shrink-0">
          {!loading && (
            <div className="hidden sm:flex items-center gap-2">
              <Progress value={progressPct} className="w-24 h-2" />
              <span className="text-xs text-muted-foreground w-8 text-right">{progressPct}%</span>
            </div>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={e => { e.stopPropagation(); dismiss(); }}
            title="Ocultar checklist"
          >
            <X className="h-4 w-4" />
          </Button>
          {isExpanded ? (
            <ChevronUp className="h-4 w-4 text-muted-foreground" />
          ) : (
            <ChevronDown className="h-4 w-4 text-muted-foreground" />
          )}
        </div>
      </button>

      {isExpanded && (
        <div className="border-t">
          <div className="px-5 py-3 flex items-center gap-2 bg-muted/20">
            <p className="text-xs text-muted-foreground flex-1">
              Siga estes passos para deixar seu Pub System pronto para operar.
            </p>
            <div className="sm:hidden flex items-center gap-1.5">
              <Progress value={progressPct} className="w-16 h-1.5" />
              <span className="text-xs text-muted-foreground">{progressPct}%</span>
            </div>
          </div>

          <ul className="divide-y">
            {items.map(item => {
              const Icon = ITEM_ICONS[item.id] ?? Circle;
              const stepsExist = getStepsForRoute(item.helpRoute, user.cargo).length > 0;

              return (
                <li
                  key={item.id}
                  className={`flex items-start gap-3 px-5 py-3.5 transition-colors ${
                    item.completed ? 'bg-green-50/50 dark:bg-green-950/20' : 'hover:bg-muted/20'
                  }`}
                >
                  <div className="mt-0.5 shrink-0">
                    {item.completed ? (
                      <CheckCircle2 className="h-5 w-5 text-green-500" />
                    ) : (
                      <Circle className="h-5 w-5 text-muted-foreground/50" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Icon className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      <span
                        className={`text-sm font-medium leading-tight ${
                          item.completed ? 'line-through text-muted-foreground' : ''
                        }`}
                      >
                        {item.title}
                      </span>
                    </div>
                    {!item.completed && (
                      <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                        {item.description}
                      </p>
                    )}
                  </div>

                  {!item.completed && (
                    <div className="flex items-center gap-1.5 shrink-0 ml-2">
                      {item.manual && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-xs text-muted-foreground"
                          onClick={() => markManualDone(item.id)}
                        >
                          Feito
                        </Button>
                      )}
                      {stepsExist && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          title="Como fazer?"
                          onClick={() => handleHowTo(item.helpRoute)}
                        >
                          <BookOpen className="h-3.5 w-3.5" />
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 px-2.5 text-xs"
                        onClick={() => handleOpen(item.route)}
                      >
                        <ExternalLink className="h-3 w-3 mr-1" />
                        Abrir
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>

          {allDone && (
            <div className="px-5 py-4 bg-green-50/50 dark:bg-green-950/20 border-t text-center">
              <p className="text-sm font-semibold text-green-700 dark:text-green-400">
                🎉 Configuração completa! Seu estabelecimento está pronto para operar.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
