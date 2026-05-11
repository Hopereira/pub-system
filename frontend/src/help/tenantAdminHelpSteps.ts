import type { HelpStep } from '@/components/help/GuidedHelpContext';

export { dashboardSteps }    from './steps/dashboardSteps';
export { empresaSteps }      from './steps/empresaSteps';
export { funcionariosSteps } from './steps/funcionariosSteps';
export { cardapioSteps }     from './steps/cardapioSteps';
export { mesasSteps }        from './steps/mesasSteps';
export { ambientesSteps }    from './steps/ambientesSteps';
export { pontosEntregaSteps }from './steps/pontosEntregaSteps';
export {
  slugSteps,
  backupSteps,
  midiasSteps,
}                            from './steps/configuracoesSteps';
export { adminModulesTourSteps } from './steps/adminModulesTourSteps';
export { perfilSteps }          from './steps/perfilSteps';
export { planoSteps }           from './steps/planoSteps';
export { paginasEventoSteps }   from './steps/paginasEventoSteps';
export { agendaEventosSteps }   from './steps/agendaEventosSteps';
export { layoutConfigSteps }   from './steps/layoutConfigSteps';

import { dashboardSteps }    from './steps/dashboardSteps';
import { empresaSteps }      from './steps/empresaSteps';
import { funcionariosSteps } from './steps/funcionariosSteps';
import { cardapioSteps }     from './steps/cardapioSteps';
import { mesasSteps }        from './steps/mesasSteps';
import { ambientesSteps }    from './steps/ambientesSteps';
import { pontosEntregaSteps }from './steps/pontosEntregaSteps';
import {
  slugSteps,
  backupSteps,
  midiasSteps,
}                            from './steps/configuracoesSteps';
import { adminModulesTourSteps } from './steps/adminModulesTourSteps';
import { perfilSteps }          from './steps/perfilSteps';
import { planoSteps }           from './steps/planoSteps';
import { paginasEventoSteps }   from './steps/paginasEventoSteps';
import { agendaEventosSteps }   from './steps/agendaEventosSteps';
import { layoutConfigSteps }   from './steps/layoutConfigSteps';

/**
 * Tour P0 — usado pelo botão global "Ajuda" no Header.
 * Cobre as rotas essenciais para o admin começar.
 */
export const p0TourSteps: HelpStep[] = [
  ...dashboardSteps,
  ...empresaSteps,
  ...funcionariosSteps,
  ...cardapioSteps,
  ...mesasSteps,
];

/**
 * Todos os steps (P0 + P1) — índice completo por rota.
 */
const allSteps: HelpStep[] = [
  ...dashboardSteps,
  ...empresaSteps,
  ...funcionariosSteps,
  ...cardapioSteps,
  ...mesasSteps,
  ...ambientesSteps,
  ...pontosEntregaSteps,
  ...slugSteps,
  ...backupSteps,
  ...midiasSteps,
  ...perfilSteps,
  ...planoSteps,
  ...paginasEventoSteps,
  ...agendaEventosSteps,
  ...layoutConfigSteps,
];

/**
 * Retorna os passos para a rota atual — usado pelo botão "Como usar esta tela?"
 */
export function getStepsForRoute(route: string, userRole: string): HelpStep[] {
  const normalized = route.split('?')[0];
  return allSteps.filter(
    (s) => s.route === normalized && s.roles.includes(userRole),
  );
}

/**
 * Tour Geral dos Módulos — explica "onde fica cada coisa?".
 * Filtrado por role; elementos ausentes no DOM usam fallback do overlay.
 */
export const moduleTourSteps: HelpStep[] = adminModulesTourSteps;

export function getModuleTourSteps(userRole: string): HelpStep[] {
  return moduleTourSteps.filter((s) => s.roles.includes(userRole));
}
