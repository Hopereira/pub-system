'use client';

import { useState, useEffect, useCallback } from 'react';
import { getEmpresa } from '@/services/empresaService';
import { getFuncionarios } from '@/services/funcionarioService';
import { getAmbientes } from '@/services/ambienteService';
import { getMesas } from '@/services/mesaService';
import { getProdutos } from '@/services/produtoService';
import { getSlug } from '@/services/tenantSettingsService';

export interface ChecklistItem {
  id: string;
  title: string;
  description: string;
  route: string;
  helpRoute: string;
  completed: boolean;
  manual: boolean;
}

export interface SetupChecklistResult {
  items: ChecklistItem[];
  completedCount: number;
  totalCount: number;
  loading: boolean;
  isDismissed: boolean;
  isExpanded: boolean;
  markManualDone: (id: string) => void;
  dismiss: () => void;
  expand: () => void;
  collapse: () => void;
  reopen: () => void;
}

const LS_PREFIX = 'pubsystem.setupChecklist';
const LS_MANUAL = `${LS_PREFIX}.completed`;
const LS_DISMISSED = `${LS_PREFIX}.dismissed`;
const LS_EXPANDED = `${LS_PREFIX}.expanded`;

function safeGetLS(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try { return localStorage.getItem(key); } catch { return null; }
}
function safeSetLS(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try { localStorage.setItem(key, value); } catch { /* noop */ }
}
function getManualSet(): Set<string> {
  const raw = safeGetLS(LS_MANUAL);
  if (!raw) return new Set();
  try { return new Set(JSON.parse(raw) as string[]); } catch { return new Set(); }
}
function saveManualSet(s: Set<string>): void {
  safeSetLS(LS_MANUAL, JSON.stringify([...s]));
}

const STATIC_ITEMS: Omit<ChecklistItem, 'completed' | 'manual'>[] = [
  {
    id: 'empresa',
    title: 'Preencher dados da empresa',
    description: 'Nome, CNPJ, telefone e endereço do seu estabelecimento.',
    route: '/dashboard/admin/empresa',
    helpRoute: '/dashboard/admin/empresa',
  },
  {
    id: 'funcionario',
    title: 'Criar pelo menos 1 funcionário',
    description: 'Garçom, caixa ou cozinheiro para operar o sistema.',
    route: '/dashboard/admin/funcionarios',
    helpRoute: '/dashboard/admin/funcionarios',
  },
  {
    id: 'ambiente',
    title: 'Criar pelo menos 1 ambiente',
    description: 'Cozinha, bar, salão — locais do seu estabelecimento.',
    route: '/dashboard/admin/ambientes',
    helpRoute: '/dashboard/admin/ambientes',
  },
  {
    id: 'mesa',
    title: 'Criar pelo menos 1 mesa',
    description: 'Mesas são vinculadas a ambientes de atendimento.',
    route: '/dashboard/admin/mesas',
    helpRoute: '/dashboard/admin/mesas',
  },
  {
    id: 'produto',
    title: 'Criar pelo menos 1 produto no cardápio',
    description: 'Adicione itens de comida ou bebida ao seu cardápio.',
    route: '/dashboard/admin/cardapio',
    helpRoute: '/dashboard/admin/cardapio',
  },
  {
    id: 'slug',
    title: 'Configurar endereço público (slug)',
    description: 'URL personalizada do seu estabelecimento para clientes.',
    route: '/dashboard/admin/configuracoes/slug',
    helpRoute: '/dashboard/admin/configuracoes/slug',
  },
  {
    id: 'backup',
    title: 'Exportar backup inicial',
    description: 'Exporte um backup dos dados antes de iniciar operações.',
    route: '/dashboard/admin/configuracoes/backup',
    helpRoute: '/dashboard/admin/configuracoes/backup',
  },
  {
    id: 'midias',
    title: 'Revisar mídias e fotos',
    description: 'Adicione fotos aos produtos para enriquecer o cardápio digital.',
    route: '/dashboard/admin/configuracoes/midias',
    helpRoute: '/dashboard/admin/configuracoes/midias',
  },
  {
    id: 'caixa',
    title: 'Abrir o caixa',
    description: 'Inicie um turno de caixa para começar a registrar vendas.',
    route: '/dashboard/operacional/caixa',
    helpRoute: '/dashboard/operacional/caixa',
  },
  {
    id: 'pedido',
    title: 'Testar um pedido',
    description: 'Abra uma comanda e registre um pedido de teste.',
    route: '/dashboard/operacional/caixa',
    helpRoute: '/dashboard/operacional/caixa',
  },
];

const MANUAL_IDS = new Set(['backup', 'midias', 'caixa', 'pedido']);

export function useTenantSetupChecklist(): SetupChecklistResult {
  const [loading, setLoading] = useState(true);
  const [autoCompleted, setAutoCompleted] = useState<Set<string>>(new Set());
  const [manualCompleted, setManualCompleted] = useState<Set<string>>(new Set());
  const [isDismissed, setIsDismissed] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);

  useEffect(() => {
    const dismissed = safeGetLS(LS_DISMISSED) === 'true';
    const expanded = safeGetLS(LS_EXPANDED);
    const manual = getManualSet();

    setIsDismissed(dismissed);
    setManualCompleted(manual);

    if (expanded === null) {
      setIsExpanded(true);
    } else {
      setIsExpanded(expanded === 'true');
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      try {
        const [empresa, funcionarios, ambientes, mesas, produtos, slugInfo] = await Promise.allSettled([
          getEmpresa(),
          getFuncionarios(),
          getAmbientes(),
          getMesas(),
          getProdutos(),
          getSlug(),
        ]);

        if (cancelled) return;

        const done = new Set<string>();

        if (empresa.status === 'fulfilled' && empresa.value) {
          const e = empresa.value;
          if (e.nomeFantasia && (e.telefone || e.endereco || e.cnpj)) {
            done.add('empresa');
          }
        }

        if (funcionarios.status === 'fulfilled' && funcionarios.value.length > 0) {
          done.add('funcionario');
        }

        if (ambientes.status === 'fulfilled' && ambientes.value.length > 0) {
          done.add('ambiente');
        }

        if (mesas.status === 'fulfilled' && mesas.value.length > 0) {
          done.add('mesa');
        }

        if (produtos.status === 'fulfilled' && produtos.value.length > 0) {
          done.add('produto');
        }

        if (slugInfo.status === 'fulfilled' && slugInfo.value.slug) {
          done.add('slug');
        }

        setAutoCompleted(done);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();
    return () => { cancelled = true; };
  }, []);

  const markManualDone = useCallback((id: string) => {
    setManualCompleted(prev => {
      const next = new Set(prev);
      next.add(id);
      saveManualSet(next);
      return next;
    });
  }, []);

  const dismiss = useCallback(() => {
    setIsDismissed(true);
    safeSetLS(LS_DISMISSED, 'true');
  }, []);

  const expand = useCallback(() => {
    setIsExpanded(true);
    safeSetLS(LS_EXPANDED, 'true');
  }, []);

  const collapse = useCallback(() => {
    setIsExpanded(false);
    safeSetLS(LS_EXPANDED, 'false');
  }, []);

  const reopen = useCallback(() => {
    setIsDismissed(false);
    safeSetLS(LS_DISMISSED, 'false');
    setIsExpanded(true);
    safeSetLS(LS_EXPANDED, 'true');
  }, []);

  const items: ChecklistItem[] = STATIC_ITEMS.map(item => ({
    ...item,
    manual: MANUAL_IDS.has(item.id),
    completed: autoCompleted.has(item.id) || manualCompleted.has(item.id),
  }));

  const completedCount = items.filter(i => i.completed).length;

  return {
    items,
    completedCount,
    totalCount: items.length,
    loading,
    isDismissed,
    isExpanded,
    markManualDone,
    dismiss,
    expand,
    collapse,
    reopen,
  };
}
