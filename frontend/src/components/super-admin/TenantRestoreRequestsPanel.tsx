'use client';

import { useCallback, useEffect, useState } from 'react';
import { tenantRestoreRequestService, TenantRestoreExecutionStatus, TenantRestoreRequest } from '@/services/tenantRestoreRequestService';

const executionLabel: Record<TenantRestoreExecutionStatus['status'], string> = {
  DISABLED: 'desabilitada por configuração',
  UNAVAILABLE: 'indisponível',
  READY: 'pronta',
};

export function TenantRestoreRequestsPanel() {
  const [tenantId, setTenantId] = useState('');
  const [pointId, setPointId] = useState('');
  const [reason, setReason] = useState('');
  const [rows, setRows] = useState<TenantRestoreRequest[]>([]);
  const [execution, setExecution] = useState<TenantRestoreExecutionStatus | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    const id = tenantId.trim();
    if (!id) return;
    setLoading(true);
    try {
      setError('');
      const [listed, readiness] = await Promise.all([
        tenantRestoreRequestService.list(id),
        tenantRestoreRequestService.executionStatus(id),
      ]);
      const polled = await Promise.all(listed
        .filter((row) => row.status === 'APPROVED' && row.execution_claim_id)
        .map((row) => tenantRestoreRequestService.status(id, row.id).then((result) => result.request)));
      const polledById = new Map(polled.map((row) => [row.id, row]));
      setRows(listed.map((row) => polledById.get(row.id) ?? row));
      setExecution(readiness);
    } catch {
      setError('Não foi possível carregar o estado real das solicitações e da execução.');
      setExecution({ enabled: false, status: 'UNAVAILABLE', reason: 'Não foi possível consultar o serviço.' });
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    if (!rows.some((row) => row.status === 'APPROVED' && row.execution_claim_id && !row.execution_outcome_unknown && !row.execution_completed_at)) return;
    const timer = setInterval(() => { void refresh(); }, 5000);
    return () => clearInterval(timer);
  }, [rows, refresh]);

  const create = async () => {
    try {
      setError('');
      await tenantRestoreRequestService.create(tenantId.trim(), pointId.trim(), reason.trim());
      setReason('');
      await refresh();
    } catch (e: any) {
      setError(e?.response?.data?.message ?? 'Solicitação recusada pela política ou pelo estado do recovery point.');
    }
  };

  const transition = async (row: TenantRestoreRequest, status: string) => {
    try {
      setError('');
      await tenantRestoreRequestService.transition(tenantId.trim(), row.id, status);
      await refresh();
    } catch (e: any) {
      setError(e?.response?.data?.message ?? 'Transição inválida.');
      await refresh();
    }
  };

  const retry = async (row: TenantRestoreRequest) => {
    try {
      setError('');
      await tenantRestoreRequestService.retry(tenantId.trim(), row.id);
    } catch (e: any) {
      setError(e?.response?.data?.message ?? 'Não foi possível iniciar a tentativa explícita de restore.');
    } finally {
      await refresh();
    }
  };

  return <section className="mt-8 rounded-lg border bg-white p-5 space-y-3">
    <h2 className="text-lg font-semibold">Solicitações de recuperação por tenant</h2>
    <p className="text-sm text-slate-600">Prontidão consultada no backend; estados e resultado ambíguo são lidos dos registros persistidos.</p>
    <div className="flex flex-wrap gap-2"><input aria-label="Tenant ID" placeholder="Tenant UUID" value={tenantId} onChange={e=>setTenantId(e.target.value)} className="border rounded p-2"/><button onClick={refresh} disabled={loading || !tenantId.trim()} className="rounded bg-slate-700 px-3 py-2 text-white disabled:opacity-50">{loading ? 'Atualizando...' : 'Consultar status'}</button></div>
    {execution && <div className="rounded border p-3 text-sm" role="status">
      <strong>Executor de restore: {executionLabel[execution.status]}</strong>
      {execution.reason && <p className="mt-1 text-slate-600">{execution.reason}</p>}
    </div>}
    <div className="flex flex-wrap gap-2"><input aria-label="Recovery point ID" placeholder="Recovery point UUID READY" value={pointId} onChange={e=>setPointId(e.target.value)} className="border rounded p-2"/><input aria-label="Motivo" placeholder="Motivo da solicitação" value={reason} onChange={e=>setReason(e.target.value)} className="border rounded p-2"/><button disabled={!tenantId||!pointId||!reason} onClick={create} className="rounded bg-blue-700 px-3 py-2 text-white disabled:opacity-50">Registrar solicitação</button></div>
    {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
    <ul className="divide-y">{rows.map(row=><li key={row.id} className="py-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><span>{row.status} · recovery point {row.recovery_point_id}</span><span>{new Date(row.created_at).toLocaleString('pt-BR')}</span></div><p>{row.reason}</p><p className="text-xs text-slate-500">Execução autorizada: {row.execution_authorized ? 'sim' : 'não'} · {row.execution_outcome_unknown ? 'resultado desconhecido; retry bloqueado' : row.execution_completed_at ? `concluído em ${new Date(row.execution_completed_at).toLocaleString('pt-BR')}` : row.execution_claim_id ? 'execução reivindicada' : 'sem execução reivindicada'} · histórico: {row.history?.length ?? 0} eventos</p>{row.result&&<pre className="mt-1 overflow-auto rounded bg-slate-50 p-2 text-xs">{JSON.stringify(row.result,null,2)}</pre>}{row.status==='REQUESTED'&&<div className="mt-2 flex gap-2"><button onClick={()=>transition(row,'APPROVED')} className="rounded border px-2 py-1">Aprovar solicitação</button><button onClick={()=>transition(row,'REJECTED')} className="rounded border px-2 py-1">Rejeitar</button><button onClick={()=>transition(row,'CANCELLED')} className="rounded border px-2 py-1">Cancelar</button></div>}{row.status==='APPROVED'&&row.execution_authorized&&!row.execution_claim_id&&!row.execution_outcome_unknown&&<button onClick={()=>retry(row)} className="mt-2 rounded border px-2 py-1">Tentar restore pendente</button>}</li>)}</ul>
  </section>;
}
