'use client';
import { useState } from 'react';
import { tenantRestoreRequestService, TenantRestoreRequest } from '@/services/tenantRestoreRequestService';

export function TenantRestoreRequestsPanel() {
  const [tenantId, setTenantId] = useState('');
  const [pointId, setPointId] = useState('');
  const [reason, setReason] = useState('');
  const [rows, setRows] = useState<TenantRestoreRequest[]>([]);
  const [error, setError] = useState('');
  const refresh = async () => { if (!tenantId.trim()) return; try { setError(''); setRows(await tenantRestoreRequestService.list(tenantId.trim())); } catch { setError('Não foi possível carregar solicitações desse tenant.'); } };
  const create = async () => { try { setError(''); await tenantRestoreRequestService.create(tenantId.trim(), pointId.trim(), reason.trim()); setReason(''); await refresh(); } catch (e: any) { setError(e?.response?.data?.message ?? 'Solicitação recusada pela política ou pelo estado do recovery point.'); } };
  const transition = async (row: TenantRestoreRequest, status: string, result?: Record<string, unknown>) => { try { setError(''); await tenantRestoreRequestService.transition(tenantId.trim(), row.id, status, result); await refresh(); } catch (e: any) { setError(e?.response?.data?.message ?? 'Transição inválida.'); } };
  return <section className="mt-8 rounded-lg border bg-white p-5 space-y-3">
    <h2 className="text-lg font-semibold">Solicitações de recuperação por tenant</h2>
    <p className="text-sm text-slate-600">Consulta estados persistidos. Aprovar registra decisão e não executa restore produtivo.</p>
    <div className="flex flex-wrap gap-2"><input aria-label="Tenant ID" placeholder="Tenant UUID" value={tenantId} onChange={e=>setTenantId(e.target.value)} className="border rounded p-2"/><button onClick={refresh} className="rounded bg-slate-700 px-3 py-2 text-white">Consultar histórico</button></div>
    <div className="flex flex-wrap gap-2"><input aria-label="Recovery point ID" placeholder="Recovery point UUID READY" value={pointId} onChange={e=>setPointId(e.target.value)} className="border rounded p-2"/><input aria-label="Motivo" placeholder="Motivo da solicitação" value={reason} onChange={e=>setReason(e.target.value)} className="border rounded p-2"/><button disabled={!tenantId||!pointId||!reason} onClick={create} className="rounded bg-blue-700 px-3 py-2 text-white disabled:opacity-50">Registrar solicitação</button></div>
    {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
    <ul className="divide-y">{rows.map(row=><li key={row.id} className="py-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><span>{row.status} · recovery point {row.recovery_point_id}</span><span>{new Date(row.created_at).toLocaleString('pt-BR')}</span></div><p>{row.reason}</p><p className="text-xs text-slate-500">Execução produtiva: bloqueada · histórico: {row.history?.length ?? 0} eventos · atualização: {row.status_changed_at ? new Date(row.status_changed_at).toLocaleString('pt-BR') : '—'}</p>{row.result&&<pre className="mt-1 overflow-auto rounded bg-slate-50 p-2 text-xs">{JSON.stringify(row.result,null,2)}</pre>}{row.status==='REQUESTED'&&<div className="mt-2 flex gap-2"><button onClick={()=>transition(row,'APPROVED')} className="rounded border px-2 py-1">Aprovar solicitação</button><button onClick={()=>transition(row,'REJECTED')} className="rounded border px-2 py-1">Rejeitar</button><button onClick={()=>transition(row,'CANCELLED')} className="rounded border px-2 py-1">Cancelar</button></div>}{row.status==='APPROVED'&&<button onClick={()=>transition(row,'RESTORE_FAILED',{code:'PRODUCTION_EXECUTION_DISABLED',message:'Runtime de restore indisponível'})} className="mt-2 rounded border px-2 py-1">Registrar execução bloqueada</button>}</li>)}</ul>
  </section>;
}
