'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Loader2, RefreshCw, ShieldCheck, Trash2, UserPlus, Users } from 'lucide-react';
import superAdminService, {
  LifecycleNotificationRecipientAssignment,
  LifecycleNotificationRecipientCandidate,
  LifecycleNotificationRecipientManagementState,
  RecipientReadiness,
} from '@/services/superAdminService';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

type RecipientRole = 'PRIMARY_OWNER' | 'BILLING_CONTACT' | 'SECURITY_CONTACT';
type ActionDialog =
  | { kind: 'define-owner'; role: 'PRIMARY_OWNER'; title: string; description: string; candidates: LifecycleNotificationRecipientCandidate[] }
  | { kind: 'transfer-owner'; role: 'PRIMARY_OWNER'; title: string; description: string; candidates: LifecycleNotificationRecipientCandidate[]; currentOwner: LifecycleNotificationRecipientAssignment }
  | { kind: 'assign-contact'; role: 'BILLING_CONTACT' | 'SECURITY_CONTACT'; title: string; description: string; candidates: LifecycleNotificationRecipientCandidate[] }
  | { kind: 'revoke'; role: RecipientRole; title: string; description: string; assignment: LifecycleNotificationRecipientAssignment };

const readinessMeta: Record<RecipientReadiness, { label: string; variant: 'success' | 'warning' | 'destructive' | 'secondary'; className: string }> = {
  CONFIGURED_VALID: { label: 'Configurado e válido', variant: 'success', className: 'border-emerald-300 bg-emerald-100 text-emerald-950 hover:bg-emerald-100' },
  NOT_CONFIGURED: { label: 'Não configurado', variant: 'secondary', className: 'border-slate-300 bg-slate-100 text-slate-950 hover:bg-slate-100' },
  CONFIGURED_INVALID: { label: 'Configuração inválida', variant: 'destructive', className: 'border-red-300 bg-red-100 text-red-950 hover:bg-red-100' },
  LEGACY_ONLY: { label: 'Somente legado', variant: 'warning', className: 'border-amber-300 bg-amber-100 text-amber-950 hover:bg-amber-100' },
};

const roleLabel: Record<RecipientRole, string> = {
  PRIMARY_OWNER: 'responsável principal',
  BILLING_CONTACT: 'contato financeiro',
  SECURITY_CONTACT: 'contato de segurança',
};

const errorByCode: Record<string, string> = {
  PRIMARY_OWNER_EXPECTATION_MISMATCH: 'Outro operador alterou o responsável principal. O estado foi atualizado.',
  IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST: 'Esta tentativa conflita com uma ação anterior. Inicie a operação novamente.',
  RECIPIENT_INACTIVE: 'Este contato não está mais ativo. A lista foi atualizada.',
  RECIPIENT_EMAIL_MISSING: 'Este contato não possui e-mail válido para ser destinatário.',
  RECIPIENT_EMAIL_INVALID: 'Este contato não possui e-mail válido para ser destinatário.',
  RECIPIENT_ROLE_NOT_ALLOWED: 'Este contato não é elegível para este papel.',
  ASSIGNMENT_NOT_FOUND: 'Esta atribuição não existe mais. O estado foi atualizado.',
  RECIPIENT_ASSIGNMENT_NOT_FOUND: 'Esta atribuição não existe mais. O estado foi atualizado.',
  ASSIGNMENT_ALREADY_REVOKED: 'Esta atribuição já foi revogada. O estado foi atualizado.',
  ASSIGNMENT_ROLE_MISMATCH: 'Esta atribuição mudou de papel. O estado foi atualizado.',
  RECIPIENT_TENANT_MISMATCH: 'O contato ou atribuição não pertence ao tenant selecionado.',
  TENANT_NOT_FOUND: 'Tenant não encontrado.',
};

function messageForError(error: any) {
  const code = error?.response?.data?.code;
  if (code && errorByCode[code]) return errorByCode[code];
  const status = error?.response?.status;
  return ({ 400: 'A solicitação não pôde ser processada.', 401: 'Sua sessão expirou. Entre novamente.', 403: 'Você não tem permissão para alterar este tenant.', 404: 'Registro não encontrado.', 409: 'O estado mudou. Atualize a ação e tente novamente.', 422: 'Os dados informados não são válidos para esta operação.', 429: 'Muitas tentativas. Aguarde alguns instantes.', 500: 'Não foi possível concluir a ação agora.' } as Record<number, string>)[status ?? 500] ?? 'Não foi possível concluir a ação agora.';
}

function newIdempotencyKey() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function displayName(item: LifecycleNotificationRecipientAssignment) {
  return item.recipientState === 'RESOLVED' ? item.display.name : 'Funcionário indisponível';
}

function displayEmail(item: LifecycleNotificationRecipientAssignment) {
  return item.recipientState === 'RESOLVED' ? item.display.emailMasked ?? 'E-mail indisponível' : 'E-mail indisponível';
}

function CandidateSelect({ candidates, value, onChange, disabled }: { candidates: LifecycleNotificationRecipientCandidate[]; value: string; onChange: (value: string) => void; disabled: boolean }) {
  return (
    <label className="block space-y-2 text-sm font-medium">
      Contato
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className="min-h-11 w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
      >
        <option value="">Selecione um contato elegível</option>
        {candidates.map((item) => (
          <option key={item.funcionarioId} value={item.funcionarioId}>
            {item.name} - {item.emailMasked ?? 'E-mail indisponível'} - {item.cargo}
          </option>
        ))}
      </select>
    </label>
  );
}

function AssignmentList({ items, empty, onRevoke, disabled }: { items: LifecycleNotificationRecipientAssignment[]; empty: string; onRevoke: (item: LifecycleNotificationRecipientAssignment) => void; disabled: boolean }) {
  if (!items.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="space-y-2">
      {items.map((item) => (
        <li key={item.assignmentId} className="flex min-w-0 flex-col gap-3 rounded-md border p-3 text-sm sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <span className={item.recipientState === 'MISSING_FUNCIONARIO' ? 'font-medium text-destructive' : 'break-words font-medium'}>
              {displayName(item)}
            </span>
            <p className="break-words text-muted-foreground">{displayEmail(item)} · {item.recipientState === 'RESOLVED' ? item.display.cargo : 'Cargo indisponível'}</p>
            {item.recipientState === 'MISSING_FUNCIONARIO' && <p className="text-xs text-muted-foreground">Assignment órfão preservado no histórico.</p>}
          </div>
          <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => onRevoke(item)} className="min-h-10 shrink-0">
            <Trash2 className="h-4 w-4" />
            Revogar atribuição
          </Button>
        </li>
      ))}
    </ul>
  );
}

function CandidateList({ items }: { items: LifecycleNotificationRecipientCandidate[] }) {
  if (!items.length) return <p className="text-sm text-muted-foreground">Nenhum candidato elegível.</p>;
  return <ul className="max-h-64 space-y-2 overflow-y-auto pr-1 text-sm">{items.map((item) => <li key={item.funcionarioId} className="min-w-0 break-words">{item.name} <span className="text-muted-foreground">· {item.emailMasked ?? 'E-mail indisponível'} · {item.cargo}</span></li>)}</ul>;
}

function hasCandidates(dialog: ActionDialog | null): dialog is Extract<ActionDialog, { candidates: LifecycleNotificationRecipientCandidate[] }> {
  return !!dialog && 'candidates' in dialog;
}

export function RecipientManagementSection({ tenantId }: { tenantId?: string | null }) {
  const [state, setState] = useState<LifecycleNotificationRecipientManagementState | null>(null);
  const [loading, setLoading] = useState(Boolean(tenantId));
  const [error, setError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [dialog, setDialog] = useState<ActionDialog | null>(null);
  const [selectedCandidateId, setSelectedCandidateId] = useState('');
  const [confirmOwnerRevoke, setConfirmOwnerRevoke] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [intentKey, setIntentKey] = useState<string | null>(null);
  const requestSequence = useRef(0);
  const activeTenantRef = useRef(tenantId);

  const load = useCallback(async (keepMessage = false) => {
    const requestId = ++requestSequence.current;
    setState(null);
    setError(null);
    if (!keepMessage) setActionMessage(null);
    if (!tenantId) { setLoading(false); return; }
    setLoading(true);
    try {
      const nextState = await superAdminService.getLifecycleNotificationRecipientManagementState(tenantId);
      if (requestId === requestSequence.current) setState(nextState);
    } catch (err: any) {
      if (requestId === requestSequence.current) setError(messageForError(err));
    } finally {
      if (requestId === requestSequence.current) setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    activeTenantRef.current = tenantId;
    setDialog(null);
    setIntentKey(null);
    setSubmitting(false);
    void load();
    return () => { requestSequence.current += 1; };
  }, [load, tenantId]);

  const openDialog = (nextDialog: ActionDialog) => {
    setDialog(nextDialog);
    setSelectedCandidateId('');
    setConfirmOwnerRevoke(false);
    setIntentKey(null);
    setActionMessage(null);
  };

  const closeDialog = () => {
    if (submitting) return;
    setDialog(null);
    setSelectedCandidateId('');
    setConfirmOwnerRevoke(false);
    setIntentKey(null);
  };

  const runMutation = async () => {
    if (!tenantId || !dialog || submitting) return;
    const mutationTenantId = tenantId;
    const key = intentKey ?? newIdempotencyKey();
    setIntentKey(key);
    setSubmitting(true);
    setActionMessage(null);
    try {
      if (dialog.kind === 'define-owner' || dialog.kind === 'transfer-owner') {
        await superAdminService.transferPrimaryOwner({
          tenantId: mutationTenantId,
          newFuncionarioId: selectedCandidateId,
          expectedCurrentOwnerAssignmentId: dialog.kind === 'transfer-owner' ? dialog.currentOwner.assignmentId : null,
          confirmation: 'TRANSFER_PRIMARY_OWNER',
          idempotencyKey: key,
        });
      } else if (dialog.kind === 'assign-contact') {
        await superAdminService.assignLifecycleNotificationRecipient({
          tenantId: mutationTenantId,
          funcionarioId: selectedCandidateId,
          role: dialog.role,
          idempotencyKey: key,
        });
      } else {
        await superAdminService.revokeLifecycleNotificationRecipient({
          tenantId: mutationTenantId,
          recipientAssignmentId: dialog.assignment.assignmentId,
          expectedRole: dialog.role,
          idempotencyKey: key,
        });
      }
      if (activeTenantRef.current !== mutationTenantId) return;
      setDialog(null);
      setIntentKey(null);
      setActionMessage({ type: 'success', text: 'Atribuição atualizada. Estado confirmado pelo backend.' });
      await load(true);
    } catch (err: any) {
      const code = err?.response?.data?.code;
      if (activeTenantRef.current !== mutationTenantId) return;
      setActionMessage({ type: 'error', text: messageForError(err) });
      if ([409].includes(err?.response?.status) || ['PRIMARY_OWNER_EXPECTATION_MISMATCH', 'RECIPIENT_ASSIGNMENT_NOT_FOUND', 'ASSIGNMENT_NOT_FOUND', 'ASSIGNMENT_ALREADY_REVOKED', 'ASSIGNMENT_ROLE_MISMATCH', 'RECIPIENT_INACTIVE', 'RECIPIENT_ROLE_NOT_ALLOWED', 'RECIPIENT_TENANT_MISMATCH'].includes(code)) {
        setDialog(null);
        setIntentKey(null);
        await load(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const activeIdsByRole = useMemo(() => {
    if (!state) return { PRIMARY_OWNER: new Set<string>(), BILLING_CONTACT: new Set<string>(), SECURITY_CONTACT: new Set<string>() };
    return {
      PRIMARY_OWNER: new Set(state.assignments.primaryOwners.map((item) => item.funcionarioId)),
      BILLING_CONTACT: new Set(state.assignments.billingContacts.map((item) => item.funcionarioId)),
      SECURITY_CONTACT: new Set(state.assignments.securityContacts.map((item) => item.funcionarioId)),
    };
  }, [state]);

  if (!tenantId) return <Card><CardContent className="pt-6 text-sm text-muted-foreground">Selecione um tenant para visualizar os destinatários.</CardContent></Card>;
  if (loading) return <div aria-busy="true" aria-label="Carregando destinatários" className="space-y-4"><Skeleton className="h-32 w-full" /><div className="grid gap-4 lg:grid-cols-2"><Skeleton className="h-48 w-full" /><Skeleton className="h-48 w-full" /></div></div>;
  if (error) return <Card role="alert"><CardContent className="flex flex-col items-start gap-4 pt-6 sm:flex-row sm:items-center sm:justify-between"><p className="text-sm text-destructive">{error}</p><Button variant="outline" size="sm" onClick={() => load()}><RefreshCw />Tentar novamente</Button></CardContent></Card>;
  if (!state) return null;

  const primary = state.readiness.primaryOwner;
  const readinessItems = [['Primary owner', primary], ['Billing', state.readiness.billingContact], ['Security', state.readiness.securityContact], ['Admins ativos', state.readiness.allActiveAdmins]] as const;
  const warn = readinessItems.some(([, detail]) => detail.readiness === 'CONFIGURED_INVALID' || detail.readiness === 'LEGACY_ONLY');
  const hasMultipleOwners = state.assignments.primaryOwners.length > 1;
  const currentOwner = state.assignments.primaryOwners.length === 1 ? state.assignments.primaryOwners[0] : null;
  const ownerCandidates = state.eligibleCandidates.primaryOwner.filter((item) => item.funcionarioId !== currentOwner?.funcionarioId);
  const billingCandidates = state.eligibleCandidates.billingContact.filter((item) => !activeIdsByRole.BILLING_CONTACT.has(item.funcionarioId));
  const securityCandidates = state.eligibleCandidates.securityContact.filter((item) => !activeIdsByRole.SECURITY_CONTACT.has(item.funcionarioId));
  const dialogCandidates = hasCandidates(dialog) ? dialog.candidates : [];
  const submitDisabled = submitting || (dialog?.kind !== 'revoke' && !selectedCandidateId) || (dialog?.kind === 'revoke' && dialog.role === 'PRIMARY_OWNER' && !confirmOwnerRevoke);

  return <div className="min-w-0 space-y-4">
    {actionMessage && !dialog && <p role="status" aria-live="polite" className={actionMessage.type === 'success' ? 'rounded-md bg-emerald-50 p-3 text-sm text-emerald-800' : 'rounded-md bg-destructive/10 p-3 text-sm text-destructive'}>{actionMessage.text}</p>}
    <Card>
      <CardHeader><CardTitle>Destinatários de lifecycle</CardTitle><CardDescription>O backend é a fonte da verdade para readiness e elegibilidade.</CardDescription></CardHeader>
      <CardContent className="space-y-3"><div className="flex flex-wrap gap-2">{readinessItems.map(([label, detail]) => <Badge key={label} variant={readinessMeta[detail.readiness].variant} className={readinessMeta[detail.readiness].className}>{label}: {readinessMeta[detail.readiness].label}</Badge>)}</div>
      {warn && <p role="alert" className="flex gap-2 rounded-md bg-destructive/10 p-3 text-sm text-destructive"><AlertTriangle className="h-4 w-4 shrink-0" /><span className="break-words">{readinessItems.flatMap(([, detail]) => detail.blockers).join(', ') || 'Verifique a configuração antes de depender destes destinatários.'}</span></p>}</CardContent>
    </Card>
    <Card>
      <CardHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div><CardTitle>Primary owner</CardTitle><CardDescription>{currentOwner ? 'Responsável atual configurado.' : hasMultipleOwners ? 'Inconsistência: há múltiplos owners ativos.' : 'Nenhum owner configurado.'}</CardDescription></div>
        {!hasMultipleOwners && (
          <Button type="button" size="sm" aria-label={currentOwner ? 'Transferir responsável principal' : 'Definir responsável principal'} onClick={() => openDialog(currentOwner ? { kind: 'transfer-owner', role: 'PRIMARY_OWNER', title: 'Transferir responsabilidade', description: 'O assignment anterior será revogado e preservado no histórico.', candidates: ownerCandidates, currentOwner } : { kind: 'define-owner', role: 'PRIMARY_OWNER', title: 'Definir responsável principal', description: 'Este contato será o principal responsável pelas notificações administrativas deste estabelecimento.', candidates: ownerCandidates })} disabled={submitting || !ownerCandidates.length}>
            <ShieldCheck className="h-4 w-4" />
            {currentOwner ? 'Transferir responsabilidade' : 'Definir responsável principal'}
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-3">{hasMultipleOwners && <p role="alert" className="flex gap-2 rounded-md bg-destructive/10 p-3 text-sm text-destructive"><AlertTriangle className="h-4 w-4 shrink-0" />Mais de um primary owner está ativo. Revogue a atribuição incorreta antes de transferir.</p>}<AssignmentList items={state.assignments.primaryOwners} empty="Nenhum primary owner configurado." disabled={submitting} onRevoke={(assignment) => openDialog({ kind: 'revoke', role: 'PRIMARY_OWNER', title: 'Revogar responsável principal', description: 'O tenant ficará temporariamente sem responsável principal. O histórico será preservado.', assignment })} /></CardContent>
    </Card>
    <div className="grid gap-4 lg:grid-cols-2">
      <Card><CardHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between"><div><CardTitle>Billing contacts ({state.assignments.billingContacts.length})</CardTitle><CardDescription>Ficará configurado como contato financeiro para futuras comunicações.</CardDescription></div><Button type="button" size="sm" aria-label="Adicionar contato financeiro" disabled={submitting || !billingCandidates.length} onClick={() => openDialog({ kind: 'assign-contact', role: 'BILLING_CONTACT', title: 'Adicionar contato financeiro', description: 'Ficará configurado como contato financeiro para futuras comunicações.', candidates: billingCandidates })}><UserPlus className="h-4 w-4" />Adicionar</Button></CardHeader><CardContent><AssignmentList items={state.assignments.billingContacts} empty="Nenhum contato de faturamento configurado." disabled={submitting} onRevoke={(assignment) => openDialog({ kind: 'revoke', role: 'BILLING_CONTACT', title: 'Revogar contato financeiro', description: 'A atribuição será revogada e preservada no histórico.', assignment })} /></CardContent></Card>
      <Card><CardHeader className="gap-3 sm:flex-row sm:items-start sm:justify-between"><div><CardTitle>Security contacts ({state.assignments.securityContacts.length})</CardTitle><CardDescription>Ficará configurado para futuras comunicações de segurança e acesso.</CardDescription></div><Button type="button" size="sm" aria-label="Adicionar contato de segurança" disabled={submitting || !securityCandidates.length} onClick={() => openDialog({ kind: 'assign-contact', role: 'SECURITY_CONTACT', title: 'Adicionar contato de segurança', description: 'Ficará configurado para receber futuras comunicações relacionadas a segurança e acesso.', candidates: securityCandidates })}><UserPlus className="h-4 w-4" />Adicionar</Button></CardHeader><CardContent><AssignmentList items={state.assignments.securityContacts} empty="Nenhum contato de segurança configurado." disabled={submitting} onRevoke={(assignment) => openDialog({ kind: 'revoke', role: 'SECURITY_CONTACT', title: 'Revogar contato de segurança', description: 'A atribuição será revogada e preservada no histórico.', assignment })} /></CardContent></Card>
    </div>
    <Card><CardHeader><CardTitle className="flex items-center gap-2"><Users className="h-4 w-4" />Candidatos elegíveis</CardTitle><CardDescription>Somente contatos retornados pelo backend aparecem aqui.</CardDescription></CardHeader><CardContent className="grid gap-5 md:grid-cols-3"><div><h4 className="mb-2 text-sm font-medium">Primary owner</h4><CandidateList items={state.eligibleCandidates.primaryOwner} /></div><div><h4 className="mb-2 text-sm font-medium">Billing</h4><CandidateList items={state.eligibleCandidates.billingContact} /></div><div><h4 className="mb-2 text-sm font-medium">Security</h4><CandidateList items={state.eligibleCandidates.securityContact} /></div></CardContent></Card>

    <AlertDialog open={!!dialog} onOpenChange={(open) => { if (!open) closeDialog(); }}>
      <AlertDialogContent className="max-w-xl">
        <AlertDialogHeader>
          <AlertDialogTitle>{dialog?.title}</AlertDialogTitle>
          <AlertDialogDescription>{dialog?.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-4">
          {dialog?.kind === 'transfer-owner' && <p className="rounded-md bg-muted p-3 text-sm">Responsável atual: <strong>{displayName(dialog.currentOwner)}</strong> · {displayEmail(dialog.currentOwner)}</p>}
          {dialog?.kind === 'revoke' && <p className="rounded-md bg-muted p-3 text-sm">Atribuição: <strong>{displayName(dialog.assignment)}</strong> · {displayEmail(dialog.assignment)} · {roleLabel[dialog.role]}</p>}
          {dialog?.kind !== 'revoke' && <CandidateSelect candidates={dialogCandidates} value={selectedCandidateId} onChange={(value) => { setSelectedCandidateId(value); setIntentKey(null); }} disabled={submitting} />}
          {dialog?.kind === 'revoke' && dialog.role === 'PRIMARY_OWNER' && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={confirmOwnerRevoke} onChange={(event) => setConfirmOwnerRevoke(event.target.checked)} disabled={submitting} className="mt-1" />
              Confirmo que o tenant ficará sem responsável principal até uma nova definição.
            </label>
          )}
          {actionMessage?.type === 'error' && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{actionMessage.text}</p>}
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={submitting}>Cancelar</AlertDialogCancel>
          <AlertDialogAction disabled={submitDisabled} onClick={(event) => { event.preventDefault(); void runMutation(); }} className={dialog?.kind === 'revoke' ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90' : undefined}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {dialog?.kind === 'revoke' ? 'Revogar atribuição' : 'Confirmar'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}
