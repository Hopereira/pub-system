'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, RefreshCw, Users } from 'lucide-react';
import superAdminService, {
  LifecycleNotificationRecipientAssignment,
  LifecycleNotificationRecipientCandidate,
  LifecycleNotificationRecipientManagementState,
  RecipientReadiness,
} from '@/services/superAdminService';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

const readinessMeta: Record<RecipientReadiness, { label: string; variant: 'success' | 'warning' | 'destructive' | 'secondary'; className: string }> = {
  CONFIGURED_VALID: { label: 'Configurado e válido', variant: 'success', className: 'border-emerald-300 bg-emerald-100 text-emerald-950 hover:bg-emerald-100' },
  NOT_CONFIGURED: { label: 'Não configurado', variant: 'secondary', className: 'border-slate-300 bg-slate-100 text-slate-950 hover:bg-slate-100' },
  CONFIGURED_INVALID: { label: 'Configuração inválida', variant: 'destructive', className: 'border-red-300 bg-red-100 text-red-950 hover:bg-red-100' },
  LEGACY_ONLY: { label: 'Somente legado', variant: 'warning', className: 'border-amber-300 bg-amber-100 text-amber-950 hover:bg-amber-100' },
};

function messageForError(status?: number) {
  return ({ 400: 'A seleção de tenant é inválida.', 401: 'Sua sessão expirou. Entre novamente.', 403: 'Você não tem permissão para visualizar este tenant.', 404: 'Tenant não encontrado.', 500: 'Não foi possível carregar o estado agora.' } as Record<number, string>)[status ?? 500] ?? 'Não foi possível carregar o estado agora.';
}

function AssignmentList({ items, empty }: { items: LifecycleNotificationRecipientAssignment[]; empty: string }) {
  if (!items.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return <ul className="space-y-2">{items.map((item) => (
    <li key={item.assignmentId} className="min-w-0 rounded-md border p-3 text-sm">
      {item.recipientState === 'MISSING_FUNCIONARIO' ? (
        <>
          <span className="font-medium text-destructive">Funcionário indisponível (assignment órfão preservado)</span>
          <p className="text-muted-foreground">E-mail indisponível · Cargo indisponível</p>
        </>
      ) : (
        <>
          <span className="break-words font-medium">{item.display.name}</span>
          <p className="break-words text-muted-foreground">{item.display.emailMasked ?? 'E-mail indisponível'} · {item.display.cargo}</p>
        </>
      )}
    </li>
  ))}</ul>;
}

function CandidateList({ items }: { items: LifecycleNotificationRecipientCandidate[] }) {
  if (!items.length) return <p className="text-sm text-muted-foreground">Nenhum candidato elegível.</p>;
  return <ul className="max-h-64 space-y-2 overflow-y-auto pr-1 text-sm">{items.map((item) => <li key={item.funcionarioId} className="min-w-0 break-words">{item.name} <span className="text-muted-foreground">· {item.emailMasked ?? 'E-mail indisponível'} · {item.cargo}</span></li>)}</ul>;
}

export function RecipientManagementSection({ tenantId }: { tenantId?: string | null }) {
  const [state, setState] = useState<LifecycleNotificationRecipientManagementState | null>(null);
  const [loading, setLoading] = useState(Boolean(tenantId));
  const [error, setError] = useState<string | null>(null);
  const requestSequence = useRef(0);
  const load = useCallback(async () => {
    const requestId = ++requestSequence.current;
    setState(null);
    setError(null);
    if (!tenantId) { setLoading(false); return; }
    setLoading(true);
    try {
      const nextState = await superAdminService.getLifecycleNotificationRecipientManagementState(tenantId);
      if (requestId === requestSequence.current) setState(nextState);
    } catch (err: any) {
      if (requestId === requestSequence.current) setError(messageForError(err?.response?.status));
    } finally {
      if (requestId === requestSequence.current) setLoading(false);
    }
  }, [tenantId]);
  useEffect(() => {
    void load();
    return () => { requestSequence.current += 1; };
  }, [load]);
  if (!tenantId) return <Card><CardContent className="pt-6 text-sm text-muted-foreground">Selecione um tenant para visualizar os destinatários.</CardContent></Card>;
  if (loading) return <div aria-busy="true" aria-label="Carregando destinatários" className="space-y-4"><Skeleton className="h-32 w-full" /><div className="grid gap-4 lg:grid-cols-2"><Skeleton className="h-48 w-full" /><Skeleton className="h-48 w-full" /></div></div>;
  if (error) return <Card role="alert"><CardContent className="flex flex-col items-start gap-4 pt-6 sm:flex-row sm:items-center sm:justify-between"><p className="text-sm text-destructive">{error}</p><Button variant="outline" size="sm" onClick={load}><RefreshCw />Tentar novamente</Button></CardContent></Card>;
  if (!state) return null;
  const primary = state.readiness.primaryOwner;
  const readinessItems = [['Primary owner', primary], ['Billing', state.readiness.billingContact], ['Security', state.readiness.securityContact], ['Admins ativos', state.readiness.allActiveAdmins]] as const;
  const warn = readinessItems.some(([, detail]) => detail.readiness === 'CONFIGURED_INVALID' || detail.readiness === 'LEGACY_ONLY');
  const hasMultipleOwners = state.assignments.primaryOwners.length > 1;
  return <div className="min-w-0 space-y-4">
    <Card>
      <CardHeader><CardTitle>Destinatários de lifecycle</CardTitle><CardDescription>O backend é a fonte da verdade para readiness e elegibilidade.</CardDescription></CardHeader>
      <CardContent className="space-y-3"><div className="flex flex-wrap gap-2">{readinessItems.map(([label, detail]) => <Badge key={label} variant={readinessMeta[detail.readiness].variant} className={readinessMeta[detail.readiness].className}>{label}: {readinessMeta[detail.readiness].label}</Badge>)}</div>
      {warn && <p role="alert" className="flex gap-2 rounded-md bg-destructive/10 p-3 text-sm text-destructive"><AlertTriangle className="h-4 w-4 shrink-0" /><span className="break-words">{readinessItems.flatMap(([, detail]) => detail.blockers).join(', ') || 'Verifique a configuração antes de depender destes destinatários.'}</span></p>}</CardContent>
    </Card>
    <Card><CardHeader><CardTitle>Primary owner</CardTitle><CardDescription>{state.assignments.primaryOwners.length === 1 ? 'Responsável atual configurado.' : hasMultipleOwners ? 'Inconsistência: há múltiplos owners ativos.' : 'Nenhum owner configurado.'}</CardDescription></CardHeader><CardContent className="space-y-3">{hasMultipleOwners && <p role="alert" className="flex gap-2 rounded-md bg-destructive/10 p-3 text-sm text-destructive"><AlertTriangle className="h-4 w-4 shrink-0" />Mais de um primary owner está ativo. Esta tela é somente leitura e não alterará a configuração.</p>}<AssignmentList items={state.assignments.primaryOwners} empty="Nenhum primary owner configurado." /></CardContent></Card>
    <div className="grid gap-4 lg:grid-cols-2">
      <Card><CardHeader><CardTitle>Billing contacts ({state.assignments.billingContacts.length})</CardTitle></CardHeader><CardContent><AssignmentList items={state.assignments.billingContacts} empty="Nenhum contato de faturamento configurado." /></CardContent></Card>
      <Card><CardHeader><CardTitle>Security contacts ({state.assignments.securityContacts.length})</CardTitle></CardHeader><CardContent><AssignmentList items={state.assignments.securityContacts} empty="Nenhum contato de segurança configurado." /></CardContent></Card>
    </div>
    <Card><CardHeader><CardTitle className="flex items-center gap-2"><Users className="h-4 w-4" />Candidatos elegíveis</CardTitle><CardDescription>Ações de gestão serão disponibilizadas em etapa posterior.</CardDescription></CardHeader><CardContent className="grid gap-5 md:grid-cols-3"><div><h4 className="mb-2 text-sm font-medium">Primary owner</h4><CandidateList items={state.eligibleCandidates.primaryOwner} /></div><div><h4 className="mb-2 text-sm font-medium">Billing</h4><CandidateList items={state.eligibleCandidates.billingContact} /></div><div><h4 className="mb-2 text-sm font-medium">Security</h4><CandidateList items={state.eligibleCandidates.securityContact} /></div></CardContent></Card>
  </div>;
}
