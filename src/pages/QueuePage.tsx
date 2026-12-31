import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Edit3,
  Eye,
  EyeOff,
  FolderOpen,
  Globe,
  ListChecks,
  Pause,
  Play,
  PlusCircle,
  RotateCcw,
  Search,
  Square,
  Terminal,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  FlowWorkerState,
  GenerationJob,
  ProductProject,
} from '@shared/types';
import { TAKE_LABELS } from '@shared/types';
import { EmptyState } from '../components/EmptyState';
import { MediaImage } from '../components/MediaImage';
import { Modal } from '../components/Modal';
import {
  FlowWorkerBadge,
  JobStatusBadge,
  ModelAngleBadge,
  QaStatusBadge,
} from '../components/StatusBadge';
import type { ToastType } from '../components/Toast';

interface QueuePageProps {
  project: ProductProject | null;
  mediaPaths: Record<string, string>;
  workerState: FlowWorkerState;
  onProjectUpdated: (project: ProductProject) => void;
  onWorkerStateUpdated: (state: FlowWorkerState) => void;
  onNavigateToNewProduct: () => void;
  onInspectJobInReview: (jobId: string) => void;
  onNotify: (type: ToastType, title: string, description?: string) => void;
}

export function QueuePage({
  project,
  mediaPaths,
  workerState,
  onProjectUpdated,
  onWorkerStateUpdated,
  onNavigateToNewProduct,
  onInspectJobInReview,
  onNotify,
}: QueuePageProps) {
  const [logsOpen, setLogsOpen] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [editingJob, setEditingJob] = useState<GenerationJob | null>(null);
  const [promptDraft, setPromptDraft] = useState('');
  const [savingPrompt, setSavingPrompt] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [clearingQueue, setClearingQueue] = useState(false);
  const logsEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (logsOpen && logsEndRef.current) {
      logsEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [workerState.logs.length, logsOpen]);

  const stats = useMemo(() => {
    const jobs = project?.jobs ?? [];
    const total = jobs.length;
    const approved = jobs.filter((j) => j.status === 'approved').length;
    const manualReview = jobs.filter((j) => j.status === 'manual_review').length;
    const pending = jobs.filter((j) =>
      ['pending', 'queued', 'generating', 'qa_running', 'retry_scheduled'].includes(j.status)
    ).length;
    const failed = jobs.filter((j) => j.status === 'failed').length;
    const cancelled = jobs.filter((j) => j.status === 'cancelled').length;
    const completed = approved + manualReview;
    const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
    return { total, approved, manualReview, pending, failed, cancelled, percent };
  }, [project]);

  if (!project) {
    return (
      <div className="p-6 max-w-5xl mx-auto animate-studio-in">
        <EmptyState
          icon={ListChecks}
          title="Nenhum produto selecionado"
          description="Crie um novo produto para gerar automaticamente os jobs de imagem por cor e take na fila do Google Flow."
          action={
            <button
              type="button"
              onClick={onNavigateToNewProduct}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold transition-colors"
            >
              <PlusCircle className="w-4 h-4" />
              Criar Novo Produto
            </button>
          }
        />
      </div>
    );
  }

  const activeProject = project;
  const isRunningThisProject =
    workerState.activeProjectSlug === activeProject.slug &&
    (workerState.status === 'running' ||
      workerState.status === 'paused' ||
      workerState.status === 'paused_auth' ||
      workerState.status === 'stopping');

  async function handleConnectFlow() {
    setBusyAction('connect');
    try {
      const res = await window.studioApi.connectFlowBrowser();
      if (res.data) onWorkerStateUpdated(res.data);
      if (res.ok) {
        onNotify('success', 'Navegador do Google Flow conectado');
      } else {
        onNotify('error', 'Falha ao conectar Google Flow', res.error);
      }
    } catch (err) {
      onNotify(
        'error',
        'Erro ao abrir navegador',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleToggleBrowser() {
    try {
      const next = await window.studioApi.toggleFlowBrowserVisibility();
      onWorkerStateUpdated(next);
    } catch (err) {
      onNotify(
        'error',
        'Erro ao alternar visibilidade',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async function handleStartQueue() {
    setBusyAction('start');
    try {
      const res = await window.studioApi.startQueue(activeProject.slug);
      if (res.data) onWorkerStateUpdated(res.data);
      if (res.ok) {
        onNotify('info', 'Fila iniciada', `Processando jobs de "${activeProject.name}".`);
      } else {
        onNotify('error', 'Não foi possível iniciar a fila', res.error);
      }
    } catch (err) {
      onNotify(
        'error',
        'Erro ao iniciar fila',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handlePauseResume() {
    setBusyAction('pause');
    try {
      const next =
        workerState.status === 'paused' || workerState.status === 'paused_auth'
          ? await window.studioApi.resumeQueue()
          : await window.studioApi.pauseQueue();
      onWorkerStateUpdated(next);
    } catch (err) {
      onNotify(
        'error',
        'Erro ao pausar/retomar',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCancelQueue() {
    setBusyAction('cancel');
    try {
      const next = await window.studioApi.cancelQueue();
      onWorkerStateUpdated(next);
      onNotify('warning', 'Cancelamento da fila solicitado');
    } catch (err) {
      onNotify(
        'error',
        'Erro ao cancelar fila',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setBusyAction(null);
    }
  }

  async function handleClearQueue(mode: 'all' | 'failed_and_cancelled') {
    setClearingQueue(true);
    try {
      const res = await window.studioApi.clearQueue(activeProject.slug, mode);
      if (res.ok && res.data) {
        onProjectUpdated(res.data);
        setConfirmClearOpen(false);
        onNotify(
          'success',
          mode === 'all' ? 'Fila limpa por completo' : 'Jobs falhos/cancelados removidos'
        );
      } else {
        onNotify('error', 'Não foi possível limpar a fila', res.error);
      }
    } catch (err) {
      onNotify(
        'error',
        'Erro ao limpar fila',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setClearingQueue(false);
    }
  }

  async function handleOpenProjectFolder() {
    try {
      const folderPath = await window.studioApi.resolveProjectPath(activeProject.slug, '');
      await window.studioApi.openPath(folderPath);
    } catch (err) {
      onNotify(
        'error',
        'Erro ao abrir pasta do produto',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async function handleRetryJob(job: GenerationJob) {
    try {
      const updated = await window.studioApi.retryJob(activeProject.slug, job.id, {
        resetAttempts: job.attempt >= job.maxRetries,
      });
      onProjectUpdated(updated);
      onNotify(
        'info',
        `Retry agendado — ${job.color} (${TAKE_LABELS[job.take]})`,
        'Clique em Iniciar Fila se o worker estiver parado.'
      );
    } catch (err) {
      onNotify(
        'error',
        'Erro ao reagendar retry',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async function handleCancelJob(job: GenerationJob) {
    try {
      const updated = await window.studioApi.setJobManualStatus(
        activeProject.slug,
        job.id,
        'cancelled'
      );
      onProjectUpdated(updated);
      onNotify('info', `Job cancelado — ${job.color} (${TAKE_LABELS[job.take]})`);
    } catch (err) {
      onNotify(
        'error',
        'Erro ao cancelar job',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  function openEditPrompt(job: GenerationJob) {
    setEditingJob(job);
    setPromptDraft(job.prompt);
  }

  async function handleSavePrompt() {
    if (!editingJob) return;
    setSavingPrompt(true);
    try {
      const updated = await window.studioApi.updateJobPrompt(
        activeProject.slug,
        editingJob.id,
        promptDraft.trim()
      );
      onProjectUpdated(updated);
      setEditingJob(null);
      onNotify('success', 'Prompt do job atualizado');
    } catch (err) {
      onNotify(
        'error',
        'Erro ao salvar prompt',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setSavingPrompt(false);
    }
  }

  async function handleClearLogs() {
    try {
      const next = await window.studioApi.clearWorkerLogs();
      onWorkerStateUpdated(next);
    } catch {
      // ignore
    }
  }

  const logLevelColor: Record<string, string> = {
    info: 'text-zinc-300',
    warn: 'text-amber-300',
    error: 'text-rose-400',
    success: 'text-emerald-400',
  };

  return (
    <div className="h-full flex flex-col overflow-hidden animate-studio-in">
      <div className="flex-1 overflow-y-auto p-6 space-y-5">
        <div className="max-w-6xl mx-auto space-y-5">
          {/* Header */}
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-lg font-bold text-zinc-100 tracking-tight truncate">
                  Fila de Geração — {activeProject.name}
                </h2>
                <FlowWorkerBadge
                  status={workerState.status}
                  browserOpen={workerState.browserOpen}
                  size="sm"
                />
              </div>
              <p className="text-xs text-zinc-400 mt-1">
                {activeProject.category} · {activeProject.colors.length} cor(es) ·{' '}
                {activeProject.takes.length} take(s)
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleOpenProjectFolder()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-xs font-medium transition-colors"
            >
              <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
              Abrir pasta
            </button>
          </div>

          {/* Auth Alert Banner when paused_auth */}
          {workerState.status === 'paused_auth' && (
            <div className="rounded-2xl bg-rose-500/12 border border-rose-500/40 p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <div className="w-9 h-9 rounded-xl bg-rose-500/20 border border-rose-500/35 flex items-center justify-center text-rose-300 shrink-0 mt-0.5">
                  <AlertTriangle className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-xs font-bold text-rose-100">
                    Autenticação ou verificação necessária no Google Flow
                  </h3>
                  <p className="text-xs text-rose-200/80 mt-0.5 leading-relaxed">
                    {workerState.authMessage ||
                      'Conclua o login na conta Google ou resolva o CAPTCHA na janela visível do navegador e depois clique em Retomar.'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {!workerState.browserVisible && workerState.browserOpen && (
                  <button
                    type="button"
                    onClick={() => void handleToggleBrowser()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 text-xs font-medium transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5 text-sky-400" />
                    Mostrar navegador
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handlePauseResume()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold transition-colors"
                >
                  <Play className="w-3.5 h-3.5" />
                  Retomar Fila
                </button>
              </div>
            </div>
          )}

          {/* Error Banner */}
          {workerState.status === 'error' && workerState.lastError && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 flex items-center gap-2.5 text-xs text-rose-200">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span className="break-words">{workerState.lastError}</span>
            </div>
          )}

          {/* KPI Pills + Progress Bar */}
          <div className="studio-card rounded-2xl p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <KpiPill label="Total" value={stats.total} tone="neutral" />
                <KpiPill label="Aprovadas" value={stats.approved} tone="emerald" />
                <KpiPill label="Em revisão" value={stats.manualReview} tone="amber" />
                <KpiPill label="Pendentes" value={stats.pending} tone="sky" />
                <KpiPill label="Falhas" value={stats.failed} tone="rose" />
              </div>
              <span className="text-xs font-semibold text-zinc-300">
                {stats.percent}% concluído
              </span>
            </div>

            <div className="h-2 bg-zinc-950 rounded-full overflow-hidden border border-zinc-800/80 flex">
              {stats.total > 0 && (
                <>
                  <div
                    className="h-full bg-emerald-500 transition-all duration-300"
                    style={{ width: `${(stats.approved / stats.total) * 100}%` }}
                    title={`Aprovadas: ${stats.approved}`}
                  />
                  <div
                    className="h-full bg-amber-500 transition-all duration-300"
                    style={{ width: `${(stats.manualReview / stats.total) * 100}%` }}
                    title={`Em revisão: ${stats.manualReview}`}
                  />
                  <div
                    className="h-full bg-rose-500/80 transition-all duration-300"
                    style={{ width: `${(stats.failed / stats.total) * 100}%` }}
                    title={`Falhas: ${stats.failed}`}
                  />
                </>
              )}
            </div>
          </div>

          {/* Action Bar */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction === 'connect'}
              onClick={() => void handleConnectFlow()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 text-zinc-100 text-xs font-medium transition-colors disabled:opacity-50"
            >
              <Globe className="w-3.5 h-3.5 text-rose-400" />
              {busyAction === 'connect' ? 'Conectando...' : 'Conectar Google Flow'}
            </button>

            <button
              type="button"
              disabled={!workerState.browserOpen}
              onClick={() => void handleToggleBrowser()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 border border-zinc-800 text-zinc-200 text-xs font-medium transition-colors"
            >
              {workerState.browserVisible ? (
                <>
                  <EyeOff className="w-3.5 h-3.5 text-zinc-400" />
                  Ocultar navegador
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5 text-sky-400" />
                  Mostrar navegador
                </>
              )}
            </button>

            <div className="h-5 w-px bg-zinc-800 mx-1 hidden sm:block" />

            <button
              type="button"
              disabled={
                busyAction === 'start' ||
                workerState.status === 'running' ||
                workerState.status === 'stopping' ||
                stats.pending === 0
              }
              onClick={() => void handleStartQueue()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-white text-xs font-semibold shadow-sm shadow-rose-500/20 disabled:shadow-none transition-colors"
            >
              <Play className="w-3.5 h-3.5" />
              Iniciar Fila
            </button>

            <button
              type="button"
              disabled={
                busyAction === 'pause' ||
                (workerState.status !== 'running' &&
                  workerState.status !== 'paused' &&
                  workerState.status !== 'paused_auth')
              }
              onClick={() => void handlePauseResume()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 disabled:bg-zinc-900 disabled:text-zinc-600 disabled:border-zinc-800 border border-amber-500/35 text-amber-200 text-xs font-semibold transition-colors"
            >
              {workerState.status === 'paused' || workerState.status === 'paused_auth' ? (
                <>
                  <Play className="w-3.5 h-3.5" />
                  Retomar
                </>
              ) : (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  Pausar
                </>
              )}
            </button>

            <button
              type="button"
              disabled={
                busyAction === 'cancel' ||
                !isRunningThisProject ||
                workerState.status === 'stopping'
              }
              onClick={() => void handleCancelQueue()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-rose-500/15 disabled:opacity-40 border border-zinc-800 hover:border-rose-500/35 text-zinc-300 hover:text-rose-200 text-xs font-medium transition-colors"
            >
              <Square className="w-3.5 h-3.5" />
              Cancelar
            </button>

            <button
              type="button"
              disabled={
                clearingQueue ||
                stats.total === 0 ||
                (isRunningThisProject &&
                  (workerState.status === 'running' ||
                    workerState.status === 'paused' ||
                    workerState.status === 'paused_auth' ||
                    workerState.status === 'stopping'))
              }
              onClick={() => setConfirmClearOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-rose-500/15 disabled:opacity-40 border border-zinc-800 hover:border-rose-500/35 text-zinc-300 hover:text-rose-200 text-xs font-medium transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Limpar Fila
            </button>
          </div>

          {/* Jobs Table */}
          <div className="studio-card rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-800/90 bg-zinc-950/60 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    <th className="py-2.5 px-4">Job (Cor / Take)</th>
                    <th className="py-2.5 px-3">Ângulo</th>
                    <th className="py-2.5 px-3">Tentativa</th>
                    <th className="py-2.5 px-3">Status & QA</th>
                    <th className="py-2.5 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {activeProject.jobs.map((job) => {
                    const isActiveJob = workerState.activeJobId === job.id;
                    const thumbPath = job.generatedFramePath
                      ? mediaPaths[job.generatedFramePath]
                      : mediaPaths[job.realPhotoPath];

                    return (
                      <tr
                        key={job.id}
                        className={`transition-colors ${
                          isActiveJob
                            ? 'bg-sky-500/8'
                            : 'hover:bg-zinc-900/60'
                        }`}
                      >
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3 min-w-[200px]">
                            <div className="w-10 h-12 rounded-lg overflow-hidden bg-zinc-950 border border-zinc-800 shrink-0">
                              <MediaImage
                                absolutePath={thumbPath}
                                alt={`${job.color} ${job.take}`}
                                fallbackLabel=""
                              />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold text-zinc-100">
                                  {job.color}
                                </span>
                                <span className="text-zinc-600">·</span>
                                <span className="text-xs text-zinc-300">
                                  {TAKE_LABELS[job.take]}
                                </span>
                              </div>
                              {job.lastError ? (
                                <p className="text-[11px] text-rose-400 truncate max-w-xs mt-0.5">
                                  {job.lastError}
                                </p>
                              ) : (
                                <p className="text-[11px] text-zinc-500 truncate max-w-xs mt-0.5 font-mono">
                                  {job.generatedFramePath ?? job.realPhotoPath}
                                </p>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-3">
                          <ModelAngleBadge angle={job.modelAngle} size="xs" />
                        </td>

                        <td className="py-3 px-3">
                          <span className="text-xs font-mono text-zinc-300">
                            {job.attempt}/{job.maxRetries}
                          </span>
                        </td>

                        <td className="py-3 px-3">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <JobStatusBadge status={job.status} size="xs" />
                            {job.qaResult && (
                              <QaStatusBadge
                                status={job.qaResult.status}
                                score={job.qaResult.score}
                                size="xs"
                              />
                            )}
                          </div>
                        </td>

                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => onInspectJobInReview(job.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800/90 hover:bg-zinc-700 text-zinc-200 text-[11px] font-medium transition-colors"
                              title="Ver na Revisão"
                            >
                              <Search className="w-3 h-3 text-rose-400" />
                              Revisão
                            </button>

                            <button
                              type="button"
                              onClick={() => openEditPrompt(job)}
                              className="p-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-zinc-100 transition-colors"
                              title="Editar prompt"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => void handleRetryJob(job)}
                              className="p-1.5 rounded-lg bg-zinc-900 hover:bg-amber-500/15 border border-zinc-800 hover:border-amber-500/35 text-zinc-400 hover:text-amber-300 transition-colors"
                              title="Reagendar Retry"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>

                            {job.status !== 'cancelled' && job.status !== 'approved' && (
                              <button
                                type="button"
                                onClick={() => void handleCancelJob(job)}
                                className="p-1.5 rounded-lg bg-zinc-900 hover:bg-rose-500/15 border border-zinc-800 hover:border-rose-500/35 text-zinc-400 hover:text-rose-300 transition-colors"
                                title="Cancelar job"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* Collapsible Real-time Console Log Panel */}
      <div className="shrink-0 border-t border-zinc-800/90 bg-zinc-950">
        <div className="flex items-center justify-between px-5 py-2 border-b border-zinc-800/60">
          <button
            type="button"
            onClick={() => setLogsOpen((v) => !v)}
            className="inline-flex items-center gap-2 text-xs font-semibold text-zinc-300 hover:text-zinc-100"
          >
            <Terminal className="w-3.5 h-3.5 text-rose-400" />
            Console do Worker
            <span className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[10px] font-mono text-zinc-400">
              {workerState.logs.length}
            </span>
            {logsOpen ? (
              <ChevronDown className="w-3.5 h-3.5 text-zinc-500" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5 text-zinc-500" />
            )}
          </button>

          <button
            type="button"
            disabled={workerState.logs.length === 0}
            onClick={() => void handleClearLogs()}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900 disabled:opacity-40 transition-colors"
          >
            <Trash2 className="w-3 h-3" />
            Limpar
          </button>
        </div>

        {logsOpen && (
          <div className="h-36 overflow-y-auto px-5 py-2.5 font-mono text-[11px] space-y-1 bg-black/50">
            {workerState.logs.length === 0 ? (
              <p className="text-zinc-600 italic">
                Aguardando eventos do worker do Google Flow e QA visual por IA...
              </p>
            ) : (
              workerState.logs.map((entry) => {
                const time = entry.timestamp
                  ? new Date(entry.timestamp).toLocaleTimeString('pt-BR', {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })
                  : '--:--:--';
                return (
                  <div key={entry.id} className="flex items-start gap-2.5 leading-snug">
                    <span className="text-zinc-600 shrink-0">[{time}]</span>
                    <span className={logLevelColor[entry.level] ?? 'text-zinc-300'}>
                      {entry.message}
                    </span>
                  </div>
                );
              })
            )}
            <div ref={logsEndRef} />
          </div>
        )}
      </div>

      {/* Edit Prompt Modal */}
      <Modal
        open={Boolean(editingJob)}
        onClose={() => setEditingJob(null)}
        title={
          editingJob
            ? `Editar Prompt — ${editingJob.color} (${TAKE_LABELS[editingJob.take]})`
            : ''
        }
        subtitle="Edite o prompt em inglês enviado ao Nano Banana 3 para este job específico."
        size="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditingJob(null)}
              className="px-3.5 py-2 rounded-xl text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={savingPrompt || !promptDraft.trim()}
              onClick={() => void handleSavePrompt()}
              className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-white text-xs font-semibold transition-colors"
            >
              {savingPrompt ? 'Salvando...' : 'Salvar Prompt'}
            </button>
          </>
        }
      >
        <textarea
          rows={10}
          value={promptDraft}
          onChange={(e) => setPromptDraft(e.target.value)}
          className="w-full px-3.5 py-3 rounded-xl text-xs font-mono leading-relaxed studio-input resize-y"
        />
      </Modal>

      {/* Confirm Clear Queue Modal */}
      <Modal
        open={confirmClearOpen}
        onClose={() => setConfirmClearOpen(false)}
        title="Limpar fila de geração?"
        subtitle={`Produto: ${activeProject.name}`}
        size="sm"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2 w-full">
            <button
              type="button"
              onClick={() => setConfirmClearOpen(false)}
              className="px-3.5 py-2 rounded-xl text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition-colors"
            >
              Voltar
            </button>
            {stats.failed + stats.cancelled > 0 && stats.failed + stats.cancelled < stats.total && (
              <button
                type="button"
                disabled={clearingQueue}
                onClick={() => void handleClearQueue('failed_and_cancelled')}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 transition-colors disabled:opacity-50"
              >
                Só falhos/cancelados ({stats.failed + stats.cancelled})
              </button>
            )}
            <button
              type="button"
              disabled={clearingQueue}
              onClick={() => void handleClearQueue('all')}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-rose-500 hover:bg-rose-400 text-white transition-colors disabled:opacity-50"
            >
              {clearingQueue ? 'Limpando...' : `Limpar tudo (${stats.total})`}
            </button>
          </div>
        }
      >
        <p className="text-xs text-zinc-300 leading-relaxed">
          Isso remove os itens da fila deste produto no <span className="font-mono text-zinc-200">project.json</span>.
          As fotos reais e arquivos já salvos na pasta continuam intactos no seu disco.
        </p>
      </Modal>
    </div>
  );
}

interface KpiPillProps {
  label: string;
  value: number;
  tone: 'neutral' | 'emerald' | 'amber' | 'sky' | 'rose';
}

function KpiPill({ label, value, tone }: KpiPillProps) {
  const styles: Record<KpiPillProps['tone'], string> = {
    neutral: 'bg-zinc-900 border-zinc-800 text-zinc-200',
    emerald: 'bg-emerald-500/12 border-emerald-500/30 text-emerald-300',
    amber: 'bg-amber-500/12 border-amber-500/30 text-amber-300',
    sky: 'bg-sky-500/12 border-sky-500/30 text-sky-300',
    rose: 'bg-rose-500/12 border-rose-500/30 text-rose-300',
  };

  return (
    <div
      className={`inline-flex items-center gap-2 px-3 py-1 rounded-full border text-xs ${styles[tone]}`}
    >
      <span className="opacity-80">{label}</span>
      <span className="font-bold">{value}</span>
    </div>
  );
}
