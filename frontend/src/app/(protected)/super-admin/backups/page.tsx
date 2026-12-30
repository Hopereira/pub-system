'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useRouter } from 'next/navigation';
import superAdminBackupService, {
  BackupCurrentStatus, BackupRecord, BackupValidationEvent, BackupStatus,
  ScanResult, ValidationResult, CreateBackupResult, RestoreTestResult,
  CleanupPolicy, CleanupPreview,
  BACKUP_STATUS_CONFIG, INTEGRITY_STATUS_CONFIG, RESTORE_TEST_STATUS_CONFIG, IntegrityStatus,
} from '@/services/superAdminBackupService';
import { Database, RefreshCw, CheckCircle, AlertTriangle, XCircle, HelpCircle, ChevronRight, ChevronLeft, FileText, Shield, Clock, Search, X, Plus, Terminal, Info, Play, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { runBackupValidationFlow } from '@/services/backupValidationFlow';
import { TenantRestoreRequestsPanel } from '@/components/super-admin/TenantRestoreRequestsPanel';
import { TenantBackupPolicySummary } from '@/components/super-admin/TenantBackupPolicySummary';
import { tenantRestoreRequestService, TenantRestoreExecutionStatus } from '@/services/tenantRestoreRequestService';

function formatBytes(b: number | null): string {
  if (!b) return '0 B';
  const s = ['B','KB','MB','GB']; const i = Math.floor(Math.log(b)/Math.log(1024));
  return `${(b/Math.pow(1024,i)).toFixed(1)} ${s[i]}`;
}
function formatAge(h: number | null): string {
  if (h===null) return '-';
  if (h<1) return `${Math.round(h*60)}min`;
  if (h<24) return `${h.toFixed(1)}h atras`;
  return `${(h/24).toFixed(1)}d atras`;
}
function formatDate(dt: string | null): string { if (!dt) return '-'; return new Date(dt).toLocaleString('pt-BR'); }
function StatusBadge({ status }: { status: BackupStatus }) {
  const cfg = BACKUP_STATUS_CONFIG[status] ?? BACKUP_STATUS_CONFIG.unknown;
  return <span className={`inline-flex px-2 py-0.5 rounded text-xs font-medium ${cfg.className}`}>{cfg.label}</span>;
}
function IntegrityBadge({ status }: { status: IntegrityStatus }) {
  const cfg = INTEGRITY_STATUS_CONFIG[status] ?? INTEGRITY_STATUS_CONFIG.unknown;
  return <span className={`inline-flex px-2 py-0.5 rounded text-xs font-medium ${cfg.className}`}>{cfg.label}</span>;
}
function StatusIcon({ status }: { status: BackupStatus }) {
  if (status==='ok') return <CheckCircle className="w-5 h-5 text-green-500" />;
  if (status==='warning') return <AlertTriangle className="w-5 h-5 text-yellow-500" />;
  if (status==='critical'||status==='unavailable') return <XCircle className="w-5 h-5 text-red-500" />;
  return <HelpCircle className="w-5 h-5 text-gray-400" />;
}
function restoreLabel(s: string): string {
  return RESTORE_TEST_STATUS_CONFIG[s as keyof typeof RESTORE_TEST_STATUS_CONFIG]?.label ?? s;
}

export default function BackupsPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<'status'|'records'|'events'>('status');
  const [loading, setLoading] = useState(true);
  const [scanLoading, setScanLoading] = useState(false);
  const [validateLoading, setValidateLoading] = useState<string|null>(null);
  const [error, setError] = useState<string|null>(null);
  const [currentStatus, setCurrentStatus] = useState<BackupCurrentStatus|null>(null);
  const [records, setRecords] = useState<BackupRecord[]>([]);
  const [recordsTotal, setRecordsTotal] = useState(0);
  const [recordsPage, setRecordsPage] = useState(1);
  const [recordsSearch, setRecordsSearch] = useState('');
  const [rsf, setRsf] = useState<BackupStatus|''>('');
  const [selectedRecord, setSelectedRecord] = useState<BackupRecord|null>(null);
  const [lastValidation, setLastValidation] = useState<ValidationResult|null>(null);
  const [events, setEvents] = useState<BackupValidationEvent[]>([]);
  const [eventsTotal, setEventsTotal] = useState(0);
  const [eventsPage, setEventsPage] = useState(1);
  const [etf, setEtf] = useState('');
  const [scanResult, setScanResult] = useState<ScanResult|null>(null);
  const [createLoading, setCreateLoading] = useState(false);
  const [createModal, setCreateModal] = useState(false);
  const [createResult, setCreateResult] = useState<CreateBackupResult|null>(null);
  const [restoreTestResult, setRestoreTestResult] = useState<RestoreTestResult|null>(null);
  const [restoreTestLoading, setRestoreTestLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<BackupRecord|null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [cleanupPolicy, setCleanupPolicy] = useState<CleanupPolicy>({ olderThanDays: 30, keepLast: 7, includeWarning: false, includeCritical: false, maxDeletes: 20 });
  const [cleanupPreview, setCleanupPreview] = useState<CleanupPreview|null>(null);
  const [cleanupReason, setCleanupReason] = useState('');
  const [cleanupConfirm, setCleanupConfirm] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const [tenantBackupId, setTenantBackupId] = useState('');
  const [tenantBackupOverview, setTenantBackupOverview] = useState<Awaited<ReturnType<typeof superAdminBackupService.getTenantBackupOverview>> | null>(null);
  const [tenantRestoreExecution, setTenantRestoreExecution] = useState<TenantRestoreExecutionStatus | null>(null);
  const [tenantBackupLoading, setTenantBackupLoading] = useState(false);

  useEffect(() => { if (!user||user.cargo!=='SUPER_ADMIN') router.push('/dashboard'); }, [user, router]);

  const loadStatus = useCallback(async () => {
    try { setCurrentStatus(await superAdminBackupService.getBackupStatus()); }
    catch { setError('Erro ao carregar status'); }
  }, []);

  const loadRecords = useCallback(async () => {
    try {
      const r = await superAdminBackupService.listBackupRecords({ search: recordsSearch||undefined, status: (rsf as BackupStatus)||undefined, page: recordsPage, limit: 20 });
      setRecords(r.items); setRecordsTotal(r.total);
    } catch { setError('Erro ao carregar registros'); }
  }, [recordsSearch, rsf, recordsPage]);

  const loadEvents = useCallback(async () => {
    try {
      const e = await superAdminBackupService.listBackupEvents({ eventType: etf||undefined, page: eventsPage, limit: 20 });
      setEvents(e.items); setEventsTotal(e.total);
    } catch { setError('Erro ao carregar eventos'); }
  }, [etf, eventsPage]);

  const loadRestoreTestStatus = useCallback(async () => {
    try { setRestoreTestResult(await superAdminBackupService.getRestoreTestStatus()); }
    catch { /* silencioso — não bloqueia a página */ }
  }, []);

  const handleRunRestoreTest = async () => {
    setRestoreTestLoading(true); setError(null);
    try {
      const r = await superAdminBackupService.runRestoreTest();
      setRestoreTestResult(r);
    } catch (e: unknown) {
      const err = e as { response?: { data?: { message?: string } } };
      setError(err?.response?.data?.message ?? 'Erro ao executar teste de restauração');
    } finally { setRestoreTestLoading(false); }
  };

  const loadTenantBackupOverview = async () => {
    const id = tenantBackupId.trim();
    if (!id) return;
    setTenantBackupLoading(true);
    try {
      const [overview, execution] = await Promise.all([
        superAdminBackupService.getTenantBackupOverview(id),
        tenantRestoreRequestService.executionStatus(id),
      ]);
      setTenantBackupOverview(overview);
      setTenantRestoreExecution(execution);
    } catch { toast.error('Não foi possível carregar os recovery points e a prontidão de restore desse tenant'); }
    finally { setTenantBackupLoading(false); }
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setLoading(true); Promise.all([loadStatus(),loadRecords(),loadEvents(),loadRestoreTestStatus()]).finally(()=>setLoading(false)); }, []);
  useEffect(() => { if (activeTab==='records') loadRecords(); }, [activeTab, recordsPage, rsf, loadRecords]);
  useEffect(() => { if (activeTab==='events') loadEvents(); }, [activeTab, eventsPage, etf, loadEvents]);

  const handleScan = async () => {
    setScanLoading(true); setScanResult(null); setError(null);
    try { const r = await superAdminBackupService.scanBackups(); setScanResult(r); await Promise.all([loadStatus(),loadRecords(),loadEvents()]); }
    catch { setError('Erro ao escanear'); } finally { setScanLoading(false); }
  };

  const handleValidate = async (rec: BackupRecord) => {
    setValidateLoading(rec.id); setLastValidation(null); setError(null);
    const result = await runBackupValidationFlow({
      backupId: rec.id,
      validate: superAdminBackupService.validateBackupRecord,
      refresh: () => Promise.all([loadRecords(), loadStatus(), loadEvents()]),
      notify: toast,
    });
    if (result) setLastValidation(result);
    else setError('Não foi possível executar a validação.');
    setValidateLoading(null);
  };

  const handleSearch = (e: React.FormEvent) => { e.preventDefault(); setRecordsPage(1); loadRecords(); };

  const handleCreateBackup = async () => {
    setCreateModal(false); setCreateLoading(true); setCreateResult(null); setError(null);
    try {
      const r = await superAdminBackupService.createBackup();
      setCreateResult(r);
      await Promise.all([loadStatus(), loadRecords(), loadEvents()]);
    } catch (e: any) {
      setError(e?.response?.data?.message ?? 'Erro ao criar backup');
    } finally { setCreateLoading(false); }
  };
  const handleDelete = async () => {
    if (!deleteTarget || deleteConfirm !== 'EXCLUIR BACKUP') return;
    setActionLoading(true); setError(null);
    try {
      await superAdminBackupService.deleteBackup(deleteTarget.id, deleteReason);
      setDeleteTarget(null); setDeleteReason(''); setDeleteConfirm('');
      await Promise.all([loadStatus(), loadRecords(), loadEvents()]);
    } catch (e: any) { setError(e?.response?.data?.message ?? 'Exclusao bloqueada'); }
    finally { setActionLoading(false); }
  };
  const handleCleanupPreview = async () => {
    setActionLoading(true); setError(null);
    try { setCleanupPreview(await superAdminBackupService.previewCleanup(cleanupPolicy)); }
    catch (e: any) { setError(e?.response?.data?.message ?? 'Erro ao gerar preview'); }
    finally { setActionLoading(false); }
  };
  const handleCleanupExecute = async () => {
    if (cleanupConfirm !== 'EXECUTAR LIMPEZA DE BACKUPS') return;
    setActionLoading(true); setError(null);
    try {
      await superAdminBackupService.executeCleanup(cleanupPolicy, cleanupReason, cleanupPolicy.includeCritical ? 'INCLUIR BACKUPS CRITICOS' : undefined);
      setCleanupPreview(null); setCleanupOpen(false); setCleanupReason(''); setCleanupConfirm('');
      await Promise.all([loadStatus(), loadRecords(), loadEvents()]);
    } catch (e: any) { setError(e?.response?.data?.message ?? 'Erro ao executar limpeza'); }
    finally { setActionLoading(false); }
  };
  if (!user||user.cargo!=='SUPER_ADMIN') return null;
  const rp = Math.ceil(recordsTotal/20); const ep = Math.ceil(eventsTotal/20);

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <TenantRestoreRequestsPanel />
      {deleteTarget&&(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-xl shadow-xl p-6 max-w-lg w-full mx-4 space-y-4">
            <div><h2 className="font-semibold text-red-700">Excluir backup</h2><p className="text-sm text-gray-600 break-all">{deleteTarget.fileName}</p></div>
            <p className="text-sm bg-red-50 border border-red-200 rounded p-3">Exclusao de backup e irreversivel. O ultimo backup valido, backups protegidos e restore em andamento sao bloqueados pelo servidor.</p>
            <textarea value={deleteReason} onChange={e=>setDeleteReason(e.target.value)} placeholder="Motivo obrigatorio (minimo 10 caracteres)" className="w-full border rounded-lg p-2 text-sm" />
            <input value={deleteConfirm} onChange={e=>setDeleteConfirm(e.target.value)} placeholder="Digite EXCLUIR BACKUP" className="w-full border rounded-lg p-2 text-sm" />
            <div className="flex justify-end gap-2"><button onClick={()=>setDeleteTarget(null)} className="px-4 py-2 border rounded-lg text-sm">Cancelar</button><button onClick={handleDelete} disabled={actionLoading||deleteReason.length<10||deleteConfirm!=='EXCLUIR BACKUP'} className="px-4 py-2 bg-red-600 text-white rounded-lg text-sm disabled:opacity-50">Excluir</button></div>
          </div>
        </div>
      )}
      {cleanupOpen&&(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-xl shadow-xl p-6 max-w-2xl w-full mx-4 space-y-4 max-h-[90vh] overflow-auto">
            <div><h2 className="font-semibold">Retencao segura de backups</h2><p className="text-xs text-gray-500">O preview nao remove arquivos. A execucao recalcula os candidatos no servidor.</p></div>
            <div className="grid grid-cols-2 gap-3">
              <label className="text-sm">Mais antigos que (dias)<input type="number" value={cleanupPolicy.olderThanDays} onChange={e=>setCleanupPolicy({...cleanupPolicy,olderThanDays:Number(e.target.value)})} className="block w-full border rounded p-2 mt-1" /></label>
              <label className="text-sm">Manter ultimos<input type="number" value={cleanupPolicy.keepLast} onChange={e=>setCleanupPolicy({...cleanupPolicy,keepLast:Number(e.target.value)})} className="block w-full border rounded p-2 mt-1" /></label>
              <label className="text-sm"><input type="checkbox" checked={cleanupPolicy.includeWarning} onChange={e=>setCleanupPolicy({...cleanupPolicy,includeWarning:e.target.checked})} className="mr-2" />Incluir warning</label>
              <label className="text-sm text-red-700"><input type="checkbox" checked={cleanupPolicy.includeCritical} onChange={e=>setCleanupPolicy({...cleanupPolicy,includeCritical:e.target.checked})} className="mr-2" />Incluir critical/invalid</label>
            </div>
            <button onClick={handleCleanupPreview} disabled={actionLoading} className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm">Gerar preview</button>
            {cleanupPreview&&<div className="border rounded-lg p-3 text-sm space-y-2"><p><strong>{cleanupPreview.quantidade}</strong> candidato(s), {formatBytes(cleanupPreview.espacoLiberavelBytes)} liberaveis. Ultimo valido preservado: {cleanupPreview.backupMaisRecentePreservado?'sim':'nao'}.</p><ul className="max-h-32 overflow-auto text-xs">{cleanupPreview.candidatos.map(c=><li key={c.id}>{c.fileName} - {formatBytes(c.fileSizeBytes)}</li>)}</ul><textarea value={cleanupReason} onChange={e=>setCleanupReason(e.target.value)} placeholder="Motivo obrigatorio" className="w-full border rounded p-2" /><input value={cleanupConfirm} onChange={e=>setCleanupConfirm(e.target.value)} placeholder="Digite EXECUTAR LIMPEZA DE BACKUPS" className="w-full border rounded p-2" /></div>}
            <div className="flex justify-end gap-2"><button onClick={()=>setCleanupOpen(false)} className="px-4 py-2 border rounded-lg text-sm">Fechar</button>{cleanupPreview&&<button onClick={handleCleanupExecute} disabled={actionLoading||cleanupPreview.quantidade===0||cleanupReason.length<10||cleanupConfirm!=='EXECUTAR LIMPEZA DE BACKUPS'} className="px-4 py-2 bg-red-600 text-white rounded-lg text-sm disabled:opacity-50">Executar limpeza</button>}</div>
          </div>
        </div>
      )}
      {createModal&&(
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-white rounded-xl shadow-xl p-6 max-w-md w-full mx-4">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-full bg-green-100 flex items-center justify-center"><Plus className="w-5 h-5 text-green-600" /></div>
              <div><h2 className="font-semibold text-gray-900">Criar Backup Agora</h2><p className="text-xs text-gray-500">pg_dump → .sql.gz comprimido</p></div>
            </div>
            <p className="text-sm text-gray-600 mb-2">Isso irá executar <code className="bg-gray-100 px-1 rounded text-xs">pg_dump</code> no banco de dados atual e salvar um arquivo <code className="bg-gray-100 px-1 rounded text-xs">.sql.gz</code> no diretório de backups.</p>
            <p className="text-sm text-yellow-700 bg-yellow-50 border border-yellow-200 rounded p-2 mb-4">⚠️ A operação pode demorar alguns segundos dependendo do tamanho do banco. Não feche a janela.</p>
            <div className="flex gap-3 justify-end">
              <button onClick={()=>setCreateModal(false)} className="px-4 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50">Cancelar</button>
              <button onClick={handleCreateBackup} className="px-4 py-2 text-sm bg-green-600 text-white rounded-lg hover:bg-green-700">Criar Backup</button>
            </div>
          </div>
        </div>
      )}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Database className="w-7 h-7 text-blue-600" />
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Monitor de Backup</h1>
            <p className="text-sm text-gray-500">Validacao operacional 24/7</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={()=>setCreateModal(true)} disabled={createLoading} className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-60 text-sm">
            <Plus className={`w-4 h-4 ${createLoading?'animate-spin':''}`} />
            {createLoading?'Criando...':'Criar Backup'}
          </button>
          <button onClick={handleScan} disabled={scanLoading} className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-60 text-sm">
            <RefreshCw className={`w-4 h-4 ${scanLoading?'animate-spin':''}`} />
            {scanLoading?'Escaneando...':'Escanear Diretorio'}
          </button>
          <button onClick={()=>{setCleanupOpen(true);setCleanupPreview(null);}} className="flex items-center gap-2 px-4 py-2 border border-red-300 text-red-700 rounded-lg hover:bg-red-50 text-sm"><Trash2 className="w-4 h-4" />Retencao</button>
        </div>
      </div>
      <section className="rounded-lg border bg-white p-4 space-y-3">
        <h2 className="font-semibold">Backup por tenant</h2>
        <div className="flex gap-2">
          <input aria-label="ID do tenant para consulta de backup" value={tenantBackupId} onChange={(e)=>setTenantBackupId(e.target.value)} placeholder="UUID do tenant" className="border rounded px-3 py-2 text-sm w-80" />
          <button onClick={loadTenantBackupOverview} disabled={tenantBackupLoading || !tenantBackupId.trim()} className="rounded bg-blue-600 text-white px-3 py-2 text-sm disabled:opacity-50">{tenantBackupLoading ? 'Consultando...' : 'Consultar'}</button>
        </div>
        {tenantBackupOverview && <div className="space-y-2 text-sm">
          <p>Plano: <strong>{tenantBackupOverview.plan?.name ?? 'Não encontrado'}</strong> ({tenantBackupOverview.plan?.code ?? '—'})</p>
          <div className="rounded border p-3"><h3 className="mb-2 font-medium">Política comercial do plano</h3><TenantBackupPolicySummary policy={tenantBackupOverview.plan?.backupPolicy ?? null} /></div>
          <p>Agendamento: <strong>{tenantBackupOverview.scheduler.status}</strong> · última tentativa: {formatDate(tenantBackupOverview.scheduler.lastAttemptAt)} · último término: {formatDate(tenantBackupOverview.scheduler.completedAt)} · próximo agendamento: {formatDate(tenantBackupOverview.scheduler.nextScheduledAt)}{tenantBackupOverview.scheduler.lastErrorCode ? ` · erro: ${tenantBackupOverview.scheduler.lastErrorCode}` : ''}</p>
          <p>Storage dos recovery points READY: {formatBytes(Number(tenantBackupOverview.storage.usedBytes))}{tenantBackupOverview.storage.quotaBytes !== null ? ` / ${formatBytes(tenantBackupOverview.storage.quotaBytes)}` : ' · sem quota individual contratada'} · {tenantBackupOverview.storage.readyRecoveryPoints} pontos READY</p>
          <p>Solicitações de restore: {tenantBackupOverview.restoreRequests.items.length} · execução: <strong>{tenantRestoreExecution?.status ?? 'não consultada'}</strong>{tenantRestoreExecution?.reason ? ` · ${tenantRestoreExecution.reason}` : ''}</p>
          <p>Recovery points persistidos: {tenantBackupOverview.recoveryPoints.length}</p>
          <ul className="divide-y">{tenantBackupOverview.recoveryPoints.map((point)=><li key={point.id} className="py-2">
            <span className="font-mono">{point.id}</span> · {point.state} · {point.sizeBytes} bytes · {point.objectCount} objetos · {new Date(point.createdAt).toLocaleString('pt-BR')}
            <span className="block text-xs break-all text-gray-500">Manifest SHA-256: {point.manifestSha256}</span>
          </li>)}</ul>
        </div>}
      </section>
      {error&&(<div className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm"><XCircle className="w-4 h-4" />{error}<button onClick={()=>setError(null)} className="ml-auto"><X className="w-4 h-4" /></button></div>)}
      {createResult&&(<div className="p-3 bg-green-50 border border-green-200 rounded-lg text-sm flex items-start gap-2"><CheckCircle className="w-4 h-4 text-green-600 flex-shrink-0 mt-0.5" /><div><p className="font-medium text-green-800">Backup criado com sucesso!</p><p className="text-green-700 font-mono text-xs break-all">{createResult.fileName}</p><p className="text-green-600 text-xs">{(createResult.fileSizeBytes/1024).toFixed(1)} KB · {createResult.durationMs}ms</p></div><button onClick={()=>setCreateResult(null)} className="ml-auto"><X className="w-4 h-4 text-green-500" /></button></div>)}
      {scanResult&&(<div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-sm"><p className="font-medium text-blue-800">Scan: {BACKUP_STATUS_CONFIG[scanResult.status]?.label}</p><p className="text-blue-700">{scanResult.scanned} escaneados, {scanResult.created} novos, {scanResult.missing} ausentes</p></div>)}
      {/* Card: Teste de Restauração */}
      <div className="bg-white border border-gray-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-purple-600" />
            <div>
              <h2 className="font-semibold text-gray-900">Teste de Restauração</h2>
              <p className="text-xs text-gray-500">Valida que o backup pode ser restaurado em ambiente isolado</p>
            </div>
          </div>
          <button
            onClick={handleRunRestoreTest}
            disabled={restoreTestLoading}
            className="flex items-center gap-2 px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 disabled:opacity-60 text-sm font-medium"
          >
            {restoreTestLoading
              ? <><Loader2 className="w-4 h-4 animate-spin" />Executando...</>
              : <><Play className="w-4 h-4" />Executar teste agora</>
            }
          </button>
        </div>

        {restoreTestResult ? (
          <div className={`rounded-lg border p-4 ${
            restoreTestResult.status === 'passed' ? 'border-green-200 bg-green-50' :
            restoreTestResult.status === 'failed' ? 'border-red-200 bg-red-50' :
            restoreTestResult.status === 'running' ? 'border-blue-200 bg-blue-50' :
            'border-gray-200 bg-gray-50'
          }`}>
            <div className="flex items-center gap-2 mb-3">
              {restoreTestResult.status === 'passed' && <CheckCircle className="w-5 h-5 text-green-600" />}
              {restoreTestResult.status === 'failed' && <XCircle className="w-5 h-5 text-red-600" />}
              {restoreTestResult.status === 'running' && <Loader2 className="w-5 h-5 text-blue-600 animate-spin" />}
              {(restoreTestResult.status === 'not_configured' || restoreTestResult.status === 'disabled') && <Info className="w-5 h-5 text-gray-400" />}
              {(restoreTestResult.status === 'skipped' || restoreTestResult.status === 'not_tested') && <AlertTriangle className="w-5 h-5 text-yellow-500" />}
              <span className="font-medium text-sm">
                {RESTORE_TEST_STATUS_CONFIG[restoreTestResult.status]?.label ?? restoreTestResult.status}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-gray-600">
              {restoreTestResult.backupFileName && (
                <div><span className="text-gray-400">Backup testado:</span><span className="ml-1 font-mono break-all">{restoreTestResult.backupFileName}</span></div>
              )}
              {restoreTestResult.backupSizeBytes && (
                <div><span className="text-gray-400">Tamanho:</span><span className="ml-1">{formatBytes(restoreTestResult.backupSizeBytes)}</span></div>
              )}
              {restoreTestResult.finishedAt && (
                <div><span className="text-gray-400">Executado em:</span><span className="ml-1">{formatDate(restoreTestResult.finishedAt)}</span></div>
              )}
              {restoreTestResult.durationMs !== null && (
                <div><span className="text-gray-400">Duração:</span><span className="ml-1">{(restoreTestResult.durationMs / 1000).toFixed(1)}s</span></div>
              )}
            </div>
            {restoreTestResult.sanityCounts && (
              <div className="mt-3 pt-3 border-t border-gray-200">
                <p className="text-xs font-medium text-gray-600 mb-1">Verificações de sanidade:</p>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(restoreTestResult.sanityCounts).map(([table, count]) => (
                    <span key={table} className="px-2 py-0.5 bg-white border border-gray-200 rounded text-xs font-mono">
                      {table}: <strong>{count >= 0 ? count : '✗'}</strong>
                    </span>
                  ))}
                </div>
              </div>
            )}
            {restoreTestResult.status === 'failed' && restoreTestResult.safeErrorMessage && (
              <div className="mt-3 pt-3 border-t border-red-200">
                <p className="text-xs text-red-700"><span className="font-medium">Erro:</span> {restoreTestResult.safeErrorMessage}</p>
              </div>
            )}
            {restoreTestResult.status === 'not_configured' && (
              <p className="text-xs text-gray-500 mt-2">Configure <code className="bg-gray-100 px-1 rounded">BACKUP_RESTORE_TEST_ENABLED=true</code> e <code className="bg-gray-100 px-1 rounded">BACKUP_RESTORE_TEST_DATABASE_URL</code> no ambiente do backend para habilitar.</p>
            )}
            {restoreTestResult.status === 'disabled' && (
              <p className="text-xs text-gray-500 mt-2">Teste desabilitado. Defina <code className="bg-gray-100 px-1 rounded">BACKUP_RESTORE_TEST_ENABLED=true</code> para habilitar.</p>
            )}
          </div>
        ) : (
          <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 text-center text-xs text-gray-400">
            Nenhum teste de restauração executado ainda.
          </div>
        )}

        <div className="border-t border-gray-100 pt-3">
          <div className="flex items-center gap-2 mb-2"><Terminal className="w-4 h-4 text-gray-400" /><span className="text-xs font-medium text-gray-600">Restauração manual de emergência (via SSH)</span></div>
          <div className="bg-gray-900 rounded-lg p-3 font-mono text-xs text-green-400 space-y-1">
            <div><span className="text-gray-500"># 1. Acesse a VM</span></div>
            <div>ssh ubuntu@134.65.248.235</div>
            <div><span className="text-gray-500"># 2. Liste os backups disponíveis</span></div>
            <div>ls -lh ~/pub-system/backups/</div>
            <div><span className="text-gray-500"># 3. Restaure (substitua ARQUIVO.sql.gz)</span></div>
            <div>{'gunzip -c backups/ARQUIVO.sql.gz | docker exec -i pub-postgres psql -U pubuser pubsystem'}</div>
          </div>
          <p className="text-xs text-red-600 mt-2">⚠️ Nunca restaure em produção sem antes parar o backend e criar um novo backup do estado atual.</p>
        </div>
      </div>
      <div className="border-b border-gray-200">
        <nav className="flex -mb-px">
          {(['status','records','events'] as const).map(tab=>(
            <button key={tab} onClick={()=>setActiveTab(tab)} className={`px-5 py-2.5 text-sm font-medium border-b-2 ${activeTab===tab?'border-blue-600 text-blue-600':'border-transparent text-gray-500'}`}>
              {tab==='status'?'Status Atual':tab==='records'?'Registros':'Historico'}
            </button>
          ))}
        </nav>
      </div>
      {loading?<div className="text-center py-12 text-gray-500">Carregando...</div>:(
      <>
        {activeTab==='status'&&currentStatus&&(
          <div className="space-y-4">
            <div className={`rounded-xl border-2 p-6 ${currentStatus.status==='ok'?'border-green-200 bg-green-50':currentStatus.status==='warning'?'border-yellow-200 bg-yellow-50':'border-red-200 bg-red-50'}`}>
              <div className="flex items-center gap-3 mb-4">
                <StatusIcon status={currentStatus.status} />
                <div>
                  <h2 className="text-lg font-semibold">Status: <StatusBadge status={currentStatus.status} /></h2>
                  <p className="text-xs text-gray-500 mt-0.5">Verificado: {formatDate(currentStatus.checkedAt)} | Max {currentStatus.maxAgeHours}h</p>
                </div>
              </div>
              {currentStatus.warnings.length>0&&(<ul className="space-y-1 mb-4">{currentStatus.warnings.map((w,i)=>(<li key={i} className="flex items-start gap-2 text-sm text-yellow-800"><AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />{w}</li>))}</ul>)}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mt-4">
                {[{l:'Total',v:currentStatus.summary.totalFiles,c:'text-gray-700'},{l:'Validos',v:currentStatus.summary.validFiles,c:'text-green-700'},{l:'Antigos',v:currentStatus.summary.oldFiles,c:'text-yellow-700'},{l:'Vazios',v:currentStatus.summary.emptyFiles,c:'text-orange-700'},{l:'Ilegiveis',v:currentStatus.summary.unreadableFiles,c:'text-red-700'}].map(s=>(
                  <div key={s.l} className="bg-white rounded-lg p-3 text-center shadow-sm"><div className={`text-2xl font-bold ${s.c}`}>{s.v}</div><div className="text-xs text-gray-500">{s.l}</div></div>
                ))}
              </div>
            </div>
            {currentStatus.lastBackup&&(
              <div className="bg-white rounded-xl border border-gray-200 p-5">
                <h3 className="font-semibold mb-3 flex items-center gap-2"><FileText className="w-4 h-4" />Backup Mais Recente</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                  <div><span className="text-gray-500">Arquivo:</span><span className="ml-2 font-mono text-xs break-all">{currentStatus.lastBackup.fileName}</span></div>
                  <div><span className="text-gray-500">Tamanho:</span> {formatBytes(currentStatus.lastBackup.fileSizeBytes)}</div>
                  <div><span className="text-gray-500">Modificado:</span> {formatDate(currentStatus.lastBackup.lastModifiedAt)} ({formatAge(currentStatus.lastBackup.ageHours)})</div>
                  <div><span className="text-gray-500">Integridade:</span><span className="ml-2"><IntegrityBadge status={currentStatus.lastBackup.integrityStatus} /></span></div>
                  <div><span className="text-gray-500">Restore Test:</span> {restoreLabel(currentStatus.lastBackup.restoreTestStatus)}</div>
                  {currentStatus.lastBackup.checksumSha256&&(<div className="md:col-span-2"><span className="text-gray-500">SHA-256:</span><span className="ml-2 font-mono text-xs break-all">{currentStatus.lastBackup.checksumSha256}</span></div>)}
                </div>
              </div>
            )}
          </div>
        )}
        {activeTab==='records'&&(
          <div className="space-y-4">
            <div className="flex flex-wrap gap-3 items-center">
              <form onSubmit={handleSearch} className="flex items-center gap-2">
                <div className="relative"><Search className="w-4 h-4 absolute left-2.5 top-2.5 text-gray-400" /><input type="text" placeholder="Buscar..." value={recordsSearch} onChange={e=>setRecordsSearch(e.target.value)} className="pl-8 pr-3 py-2 border border-gray-300 rounded-lg text-sm w-48" /></div>
                <button type="submit" className="px-3 py-2 bg-gray-100 rounded-lg text-sm hover:bg-gray-200">Buscar</button>
              </form>
              <select value={rsf} onChange={e=>{setRsf(e.target.value as BackupStatus|'');setRecordsPage(1);}} className="px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white">
                <option value="">Todos</option><option value="ok">OK</option><option value="warning">Atencao</option><option value="critical">Critico</option><option value="invalid">Invalido</option><option value="missing">Ausente</option><option value="deleted">Excluido</option><option value="protected">Protegido</option>
              </select>
            </div>
            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-gray-50"><tr>{['Arquivo','Status','Motivo','Tamanho','Modificado','Integridade','Acoes'].map(h=>(<th key={h} className="text-left px-4 py-3 text-gray-500 font-medium">{h}</th>))}</tr></thead>
                <tbody className="divide-y divide-gray-100">
                  {records.length===0?(<tr><td colSpan={7} className="text-center py-8 text-gray-400">Nenhum registro</td></tr>):records.map(rec=>(
                    <React.Fragment key={rec.id}>
                      <tr className="hover:bg-gray-50 cursor-pointer" onClick={()=>setSelectedRecord(selectedRecord?.id===rec.id?null:rec)}>
                        <td className="px-4 py-3"><div className="flex items-center gap-2"><FileText className="w-4 h-4 text-gray-400" /><span className="font-mono text-xs truncate max-w-xs" title={rec.fileName}>{rec.fileName}</span></div></td>
                        <td className="px-4 py-3"><StatusBadge status={rec.status} /></td>
                        <td className="px-4 py-3 text-xs text-gray-600 max-w-[220px] truncate" title={rec.statusReason??''}>{rec.statusReason??'-'}</td>
                        <td className="px-4 py-3 text-gray-600">{formatBytes(rec.fileSizeBytes)}</td>
                        <td className="px-4 py-3 text-gray-600"><div>{formatDate(rec.lastModifiedAt)}</div><div className="text-xs text-gray-400">{formatAge(rec.ageHours)}</div></td>
                        <td className="px-4 py-3"><IntegrityBadge status={rec.integrityStatus} /></td>
                        <td className="px-4 py-3"><div className="flex gap-1"><button onClick={e=>{e.stopPropagation();handleValidate(rec);}} disabled={validateLoading===rec.id||!rec.existsPhysically} className="flex items-center gap-1 px-2 py-1 bg-blue-50 text-blue-700 rounded text-xs hover:bg-blue-100 disabled:opacity-60"><Shield className="w-3 h-3" />{validateLoading===rec.id?'...':rec.lastValidationAt?'Revalidar':'Validar'}</button>{rec.canDelete&&<button onClick={e=>{e.stopPropagation();setDeleteTarget(rec);}} className="flex items-center gap-1 px-2 py-1 bg-red-50 text-red-700 rounded text-xs hover:bg-red-100"><Trash2 className="w-3 h-3" />Excluir</button>}</div></td>
                      </tr>
                      {selectedRecord?.id===rec.id&&(
                        <tr className="bg-blue-50/50"><td colSpan={7} className="px-4 py-3 text-xs text-gray-600">
                          <div className="font-medium mb-1">Detalhes</div>
                          <div className="grid grid-cols-3 gap-2">
                            <div>Tipo: {rec.origin}</div><div>Ext: {rec.extension||'-'}</div><div>Arquivo fisico: {rec.existsPhysically?'Sim':'Nao'}</div>
                            <div>Protegido: {rec.isProtected?'Sim':'Nao'}</div><div>Pode excluir: {rec.canDelete?'Sim':'Nao'}</div><div>Restore: {restoreLabel(rec.restoreTestStatus)}</div>
                          </div>
                          {rec.statusReason&&<div className="mt-1 text-yellow-800">Motivo do status: {rec.statusReason}</div>}
                          {rec.cannotDeleteReason&&<div className="mt-1 text-red-700">Exclusao bloqueada: {rec.cannotDeleteReason}</div>}
                          {rec.checksumSha256&&<div className="mt-1">SHA-256:<span className="font-mono ml-1 text-xs break-all">{rec.checksumSha256}</span></div>}
                          {lastValidation&&validateLoading===null&&(<div className="mt-2 pt-2 border-t border-blue-100"><div className="font-medium mb-1">Ultima Validacao</div><ul>{lastValidation.details.map((d,i)=><li key={i}>- {d}</li>)}</ul></div>)}
                        </td></tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            {rp>1&&(<div className="flex items-center justify-between text-sm text-gray-500"><span>{recordsTotal} registros</span><div className="flex gap-2"><button onClick={()=>setRecordsPage(p=>Math.max(1,p-1))} disabled={recordsPage===1} className="p-1.5 border rounded disabled:opacity-50"><ChevronLeft className="w-4 h-4" /></button><span>{recordsPage}/{rp}</span><button onClick={()=>setRecordsPage(p=>Math.min(rp,p+1))} disabled={recordsPage===rp} className="p-1.5 border rounded disabled:opacity-50"><ChevronRight className="w-4 h-4" /></button></div></div>)}
          </div>
        )}
        {activeTab==='events'&&(
          <div className="space-y-4">
            <select value={etf} onChange={e=>{setEtf(e.target.value);setEventsPage(1);}} className="px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white">
              <option value="">Todos os tipos</option>
              {['backup_validated','backup_invalid','checksum_mismatch','invalid_gzip','file_too_small','backup_detected','backup_missing','backup_old','backup_empty','backup_unreadable','manual_validation','scan_completed','scan_error'].map(t=>(<option key={t} value={t}>{t}</option>))}
            </select>
            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-gray-50"><tr>{['Tipo','Status','Mensagem','Data'].map(h=>(<th key={h} className="text-left px-4 py-3 text-gray-500 font-medium">{h}</th>))}</tr></thead>
                <tbody className="divide-y divide-gray-100">
                  {events.length===0?(<tr><td colSpan={4} className="text-center py-8 text-gray-400">Nenhum evento</td></tr>):events.map(evt=>(
                    <tr key={evt.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3"><code className="text-xs bg-gray-100 px-1.5 py-0.5 rounded">{evt.eventType}</code></td>
                      <td className="px-4 py-3"><span className={`px-2 py-0.5 rounded text-xs font-medium ${evt.status==='ok'?'bg-green-100 text-green-700':evt.status==='warning'?'bg-yellow-100 text-yellow-700':evt.status==='critical'||evt.status==='invalid'?'bg-red-100 text-red-700':'bg-gray-100 text-gray-600'}`}>{evt.status}</span></td>
                      <td className="px-4 py-3 text-gray-600 max-w-xs truncate" title={evt.message??''}>{evt.message??'-'}</td>
                      <td className="px-4 py-3 text-gray-500"><div className="flex items-center gap-1"><Clock className="w-3 h-3" />{formatDate(evt.createdAt)}</div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {ep>1&&(<div className="flex items-center justify-between text-sm text-gray-500"><span>{eventsTotal} eventos</span><div className="flex gap-2"><button onClick={()=>setEventsPage(p=>Math.max(1,p-1))} disabled={eventsPage===1} className="p-1.5 border rounded disabled:opacity-50"><ChevronLeft className="w-4 h-4" /></button><span>{eventsPage}/{ep}</span><button onClick={()=>setEventsPage(p=>Math.min(ep,p+1))} disabled={eventsPage===ep} className="p-1.5 border rounded disabled:opacity-50"><ChevronRight className="w-4 h-4" /></button></div></div>)}
          </div>
        )}
      </>
      )}
    </div>
  );
}
