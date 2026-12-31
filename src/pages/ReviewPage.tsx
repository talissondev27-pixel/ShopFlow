import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Loader2,
  Maximize2,
  PlusCircle,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type {
  GenerationJob,
  ProductProject,
  QaChecks,
} from '@shared/types';
import { TAKE_LABELS } from '@shared/types';
import { EmptyState } from '../components/EmptyState';
import { MediaImage } from '../components/MediaImage';
import { Modal } from '../components/Modal';
import {
  JobStatusBadge,
  ModelAngleBadge,
  QaStatusBadge,
} from '../components/StatusBadge';
import type { ToastType } from '../components/Toast';

interface ReviewPageProps {
  project: ProductProject | null;
  mediaPaths: Record<string, string>;
  focusedJobId: string | null;
  onClearFocusedJob: () => void;
  onProjectUpdated: (project: ProductProject) => void;
  onNavigateToNewProduct: () => void;
  onNavigateToVideoPrompts: () => void;
  onNotify: (type: ToastType, title: string, description?: string) => void;
}

type StatusFilter = 'all' | 'approved' | 'manual_review' | 'pending' | 'failed';

const QA_CHECK_ITEMS: Array<{ key: keyof QaChecks; label: string }> = [
  { key: 'color_match', label: 'Cor' },
  { key: 'fabric_and_fit', label: 'Tecido/Caimento' },
  { key: 'details_match', label: 'Detalhes' },
  { key: 'faceless_framing', label: 'Sem rosto/Faceless' },
  { key: 'hands_and_anatomy', label: 'Mãos/Anatomia' },
  { key: 'no_text_or_artifacts', label: 'Sem texto/artefatos' },
];

export function ReviewPage({
  project,
  mediaPaths,
  focusedJobId,
  onClearFocusedJob,
  onProjectUpdated,
  onNavigateToNewProduct,
  onNavigateToVideoPrompts,
  onNotify,
}: ReviewPageProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [colorFilter, setColorFilter] = useState<string>('all');
  const [runningQaId, setRunningQaId] = useState<string | null>(null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [expandedHistory, setExpandedHistory] = useState<Record<string, boolean>>({});

  // Lightbox modal
  const [lightbox, setLightbox] = useState<{
    title: string;
    realPath?: string;
    framePath?: string;
    mode: 'side-by-side' | 'real' | 'frame';
  } | null>(null);

  // Retry modal
  const [retryTarget, setRetryTarget] = useState<GenerationJob | null>(null);
  const [retryInstruction, setRetryInstruction] = useState('');
  const [resetAttempts, setResetAttempts] = useState(true);
  const [submittingRetry, setSubmittingRetry] = useState(false);

  useEffect(() => {
    if (focusedJobId) {
      setStatusFilter('all');
      setColorFilter('all');
    }
  }, [focusedJobId]);

  const counts = useMemo(() => {
    const jobs = project?.jobs ?? [];
    return {
      all: jobs.length,
      approved: jobs.filter((j) => j.status === 'approved').length,
      manual_review: jobs.filter((j) => j.status === 'manual_review').length,
      pending: jobs.filter((j) =>
        ['pending', 'queued', 'generating', 'qa_running', 'retry_scheduled'].includes(j.status)
      ).length,
      failed: jobs.filter((j) => j.status === 'failed').length,
    };
  }, [project]);

  const filteredJobs = useMemo(() => {
    if (!project) return [];
    return project.jobs.filter((job) => {
      if (focusedJobId && job.id !== focusedJobId) return false;
      if (colorFilter !== 'all' && job.color !== colorFilter) return false;
      if (statusFilter === 'approved') return job.status === 'approved';
      if (statusFilter === 'manual_review') return job.status === 'manual_review';
      if (statusFilter === 'pending') {
        return ['pending', 'queued', 'generating', 'qa_running', 'retry_scheduled'].includes(
          job.status
        );
      }
      if (statusFilter === 'failed') return job.status === 'failed';
      return true;
    });
  }, [project, statusFilter, colorFilter, focusedJobId]);

  if (!project) {
    return (
      <div className="p-6 max-w-5xl mx-auto animate-studio-in">
        <EmptyState
          icon={ShieldCheck}
          title="Nenhum produto para revisar"
          description="Crie um produto e gere ou envie frames manualmente para comparar lado a lado com a foto real e rodar o QA visual por IA (Antigravity CLI ou Gemini API)."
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

  async function handleManualUpload(job: GenerationJob) {
    try {
      const picked = await window.studioApi.pickImages({
        multiple: false,
        title: `Upload manual do frame — ${job.color} (${TAKE_LABELS[job.take]})`,
      });
      if (picked.canceled || picked.paths.length === 0) return;

      setUploadingId(job.id);
      const updated = await window.studioApi.uploadManualFrame(
        activeProject.slug,
        job.id,
        picked.paths[0]
      );
      onProjectUpdated(updated);
      onNotify(
        'success',
        'Frame manual importado',
        `${job.color} · ${TAKE_LABELS[job.take]} — pronto para rodar QA IA.`
      );
    } catch (err) {
      onNotify(
        'error',
        'Erro no upload manual',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setUploadingId(null);
    }
  }

  async function handleRunQa(job: GenerationJob) {
    setRunningQaId(job.id);
    try {
      const res = await window.studioApi.runQaForJob(activeProject.slug, job.id);
      if (res.ok && res.data) {
        onProjectUpdated(res.data);
        const refreshed = res.data.jobs.find((j) => j.id === job.id);
        const score = refreshed?.qaResult?.score;
        onNotify(
          refreshed?.status === 'approved' ? 'success' : 'warning',
          `QA concluído — ${job.color} (${TAKE_LABELS[job.take]})`,
          typeof score === 'number' ? `Score: ${score}/100` : undefined
        );
      } else {
        onNotify('error', 'Falha ao rodar QA IA', res.error ?? 'Verifique o Antigravity CLI (agy) ou a chave Gemini em Configurações.');
      }
    } catch (err) {
      onNotify(
        'error',
        'Erro no QA IA',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setRunningQaId(null);
    }
  }

  async function handleApprove(job: GenerationJob) {
    try {
      const updated = await window.studioApi.setJobManualStatus(
        activeProject.slug,
        job.id,
        'approved'
      );
      onProjectUpdated(updated);
      onNotify('success', `Frame aprovado — ${job.color} (${TAKE_LABELS[job.take]})`);
    } catch (err) {
      onNotify(
        'error',
        'Erro ao aprovar frame',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  function openRetryModal(job: GenerationJob) {
    setRetryTarget(job);
    setRetryInstruction(job.qaResult?.retry_instruction ?? job.retryInstruction ?? '');
    setResetAttempts(job.attempt >= job.maxRetries);
  }

  async function handleConfirmRetry() {
    if (!retryTarget) return;
    setSubmittingRetry(true);
    try {
      const updated = await window.studioApi.retryJob(activeProject.slug, retryTarget.id, {
        retryInstruction: retryInstruction.trim() || undefined,
        resetAttempts,
      });
      onProjectUpdated(updated);
      setRetryTarget(null);
      onNotify(
        'info',
        `Retry agendado — ${retryTarget.color} (${TAKE_LABELS[retryTarget.take]})`,
        'Vá na aba Fila e clique em Iniciar Fila para regenerar.'
      );
    } catch (err) {
      onNotify(
        'error',
        'Erro ao agendar retry',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setSubmittingRetry(false);
    }
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-5 animate-studio-in pb-10">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-zinc-100 tracking-tight">
            Revisão Visual & QA — {activeProject.name}
          </h2>
          <p className="text-xs text-zinc-400 mt-1">
            Compare Foto Real × Frame Gerado, rode QA automático via Antigravity CLI (ou Gemini API)
            ou faça upload manual de frames para testar sem Playwright.
          </p>
        </div>

        {counts.approved > 0 && (
          <button
            type="button"
            onClick={onNavigateToVideoPrompts}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-200 text-xs font-semibold transition-colors"
          >
            <Clapperboard className="w-3.5 h-3.5" />
            Prompts Vídeo ({counts.approved} aprov.)
          </button>
        )}
      </div>

      {/* Focused Job Banner */}
      {focusedJobId && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-sky-500/12 border border-sky-500/35 text-xs text-sky-200">
          <span>Mostrando apenas o job selecionado a partir da Fila.</span>
          <button
            type="button"
            onClick={onClearFocusedJob}
            className="px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 font-semibold transition-colors"
          >
            Mostrar todos os jobs
          </button>
        </div>
      )}

      {/* Filters */}
      <div className="studio-card rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'Todos', count: counts.all },
              { id: 'approved', label: 'Aprovadas', count: counts.approved },
              { id: 'manual_review', label: 'Revisão Manual', count: counts.manual_review },
              { id: 'pending', label: 'Pendentes', count: counts.pending },
              { id: 'failed', label: 'Falhas', count: counts.failed },
            ] as const
          ).map((chip) => {
            const active = statusFilter === chip.id && !focusedJobId;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => {
                  onClearFocusedJob();
                  setStatusFilter(chip.id);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                  active
                    ? 'bg-rose-500/15 text-rose-100 border-rose-500/40'
                    : 'bg-zinc-950/60 text-zinc-400 border-zinc-800 hover:text-zinc-200 hover:border-zinc-700'
                }`}
              >
                {chip.label}
                <span className="text-[10px] opacity-75 font-mono">{chip.count}</span>
              </button>
            );
          })}
        </div>

        {/* Color Filter Chips */}
        {activeProject.colors.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-zinc-500 mr-1">Cor:</span>
            <button
              type="button"
              onClick={() => {
                onClearFocusedJob();
                setColorFilter('all');
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] border transition-colors ${
                colorFilter === 'all'
                  ? 'bg-zinc-800 text-zinc-100 border-zinc-600'
                  : 'bg-zinc-950/50 text-zinc-400 border-zinc-800 hover:text-zinc-200'
              }`}
            >
              Todas
            </button>
            {activeProject.colors.map((color) => (
              <button
                key={color}
                type="button"
                onClick={() => {
                  onClearFocusedJob();
                  setColorFilter(color);
                }}
                className={`px-2.5 py-1 rounded-lg text-[11px] border transition-colors ${
                  colorFilter === color
                    ? 'bg-rose-500/15 text-rose-200 border-rose-500/40'
                    : 'bg-zinc-950/50 text-zinc-400 border-zinc-800 hover:text-zinc-200'
                }`}
              >
                {color}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Cards Grid */}
      {filteredJobs.length === 0 ? (
        <EmptyState
          compact
          icon={ShieldCheck}
          title="Nenhum job encontrado neste filtro"
          description="Tente alterar os filtros de status ou cor acima para visualizar outros frames."
        />
      ) : (
        <div className="space-y-4">
          {filteredJobs.map((job) => {
            const realAbs = mediaPaths[job.realPhotoPath];
            const frameAbs = job.generatedFramePath
              ? mediaPaths[job.generatedFramePath]
              : undefined;
            const qa = job.qaResult;
            const isQaRunning = runningQaId === job.id || job.status === 'qa_running';
            const isUploading = uploadingId === job.id;
            const historyOpen = Boolean(expandedHistory[job.id]);

            return (
              <article
                key={job.id}
                className="studio-card rounded-2xl overflow-hidden transition-colors"
              >
                {/* Card Header */}
                <div className="px-4 py-3 border-b border-zinc-800/80 flex flex-wrap items-center justify-between gap-3 bg-zinc-950/40">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-zinc-100">{job.color}</span>
                    <span className="text-zinc-600">·</span>
                    <span className="text-xs font-medium text-zinc-300">
                      {TAKE_LABELS[job.take]}
                    </span>
                    <ModelAngleBadge angle={job.modelAngle} size="xs" />
                    <span className="text-[11px] font-mono text-zinc-500">
                      tentativa {job.attempt}/{job.maxRetries}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <JobStatusBadge status={job.status} size="sm" />
                    {qa && <QaStatusBadge status={qa.status} score={qa.score} size="sm" />}
                  </div>
                </div>

                {/* Card Body: Side-by-side images + QA details */}
                <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-5">
                  {/* Side-by-Side Comparison */}
                  <div className="lg:col-span-6 grid grid-cols-2 gap-3">
                    {/* Foto Real */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-zinc-400">Foto Real</span>
                        {realAbs && (
                          <button
                            type="button"
                            onClick={() =>
                              setLightbox({
                                title: `${job.color} · ${TAKE_LABELS[job.take]}`,
                                realPath: realAbs,
                                framePath: frameAbs,
                                mode: frameAbs ? 'side-by-side' : 'real',
                              })
                            }
                            className="text-zinc-500 hover:text-zinc-200 inline-flex items-center gap-1"
                          >
                            <Maximize2 className="w-3 h-3" />
                            Zoom
                          </button>
                        )}
                      </div>
                      <div
                        onClick={() =>
                          realAbs &&
                          setLightbox({
                            title: `${job.color} · ${TAKE_LABELS[job.take]}`,
                            realPath: realAbs,
                            framePath: frameAbs,
                            mode: frameAbs ? 'side-by-side' : 'real',
                          })
                        }
                        className="aspect-[3/4] rounded-xl overflow-hidden bg-zinc-950 border border-zinc-800 cursor-zoom-in"
                      >
                        <MediaImage
                          absolutePath={realAbs}
                          alt={`Foto real — ${job.color}`}
                          fallbackLabel="Foto real ausente"
                        />
                      </div>
                    </div>

                    {/* Frame Gerado */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-zinc-400">Frame Gerado</span>
                        {frameAbs && (
                          <button
                            type="button"
                            onClick={() =>
                              setLightbox({
                                title: `${job.color} · ${TAKE_LABELS[job.take]}`,
                                realPath: realAbs,
                                framePath: frameAbs,
                                mode: 'side-by-side',
                              })
                            }
                            className="text-zinc-500 hover:text-zinc-200 inline-flex items-center gap-1"
                          >
                            <Maximize2 className="w-3 h-3" />
                            Comparar
                          </button>
                        )}
                      </div>
                      <div
                        onClick={() =>
                          frameAbs &&
                          setLightbox({
                            title: `${job.color} · ${TAKE_LABELS[job.take]}`,
                            realPath: realAbs,
                            framePath: frameAbs,
                            mode: 'side-by-side',
                          })
                        }
                        className={`aspect-[3/4] rounded-xl overflow-hidden bg-zinc-950 border ${
                          job.status === 'approved'
                            ? 'border-emerald-500/40'
                            : job.status === 'manual_review'
                            ? 'border-amber-500/40'
                            : 'border-zinc-800'
                        } ${frameAbs ? 'cursor-zoom-in' : ''}`}
                      >
                        <MediaImage
                          key={`${frameAbs ?? 'empty'}-${job.updatedAt}`}
                          absolutePath={frameAbs}
                          alt={`Frame gerado — ${job.color} ${job.take}`}
                          fallbackLabel="Aguardando frame (gere ou faça upload manual)"
                        />
                      </div>
                    </div>
                  </div>

                  {/* QA Evaluation & Actions */}
                  <div className="lg:col-span-6 flex flex-col justify-between gap-4">
                    <div className="space-y-3.5">
                      {/* Score Bar */}
                      {qa ? (
                        <div className="rounded-xl bg-zinc-950/80 border border-zinc-800/90 p-3.5 space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-zinc-200">
                              Checklist QA Visual IA
                            </span>
                            <span
                              className={`text-sm font-bold font-mono ${
                                qa.score >= 85
                                  ? 'text-emerald-400'
                                  : qa.score >= 65
                                  ? 'text-amber-400'
                                  : 'text-rose-400'
                              }`}
                            >
                              {qa.score}/100
                            </span>
                          </div>

                          <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                            <div
                              className={`h-full transition-all ${
                                qa.score >= 85
                                  ? 'bg-emerald-500'
                                  : qa.score >= 65
                                  ? 'bg-amber-500'
                                  : 'bg-rose-500'
                              }`}
                              style={{ width: `${Math.min(100, Math.max(0, qa.score))}%` }}
                            />
                          </div>

                          {/* 6 Structured QA Pills */}
                          <div className="flex flex-wrap gap-1.5">
                            {QA_CHECK_ITEMS.map((item) => {
                              const passed = qa.checks[item.key];
                              return (
                                <span
                                  key={item.key}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium border ${
                                    passed
                                      ? 'bg-emerald-500/12 text-emerald-300 border-emerald-500/30'
                                      : 'bg-rose-500/12 text-rose-300 border-rose-500/35'
                                  }`}
                                >
                                  {passed ? (
                                    <Check className="w-3 h-3" />
                                  ) : (
                                    <X className="w-3 h-3" />
                                  )}
                                  {item.label}
                                </span>
                              );
                            })}
                          </div>

                          {/* Issues list in PT */}
                          {qa.issues.length > 0 && (
                            <div className="space-y-1 pt-1 border-t border-zinc-800/80">
                              <p className="text-[11px] font-semibold text-amber-300">
                                Problemas apontados:
                              </p>
                              <ul className="space-y-1">
                                {qa.issues.map((issue, idx) => (
                                  <li
                                    key={idx}
                                    className="text-xs text-zinc-300 flex items-start gap-1.5"
                                  >
                                    <span className="text-amber-400 mt-0.5">•</span>
                                    <span>{issue}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {/* Retry Instruction */}
                          {qa.retry_instruction && (
                            <div className="rounded-lg bg-amber-500/8 border border-amber-500/25 p-2.5">
                              <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-300 mb-1">
                                Sugestão de ajuste (EN)
                              </p>
                              <p className="text-[11px] font-mono text-zinc-200 leading-relaxed">
                                {qa.retry_instruction}
                              </p>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="rounded-xl bg-zinc-950/60 border border-dashed border-zinc-800 p-4 text-xs text-zinc-400 space-y-1">
                          <p className="font-medium text-zinc-300">Nenhuma avaliação QA ainda</p>
                          <p className="leading-relaxed">
                            Gere o frame pela Fila ou use <strong>Upload manual</strong> abaixo e
                            clique em <strong>Rodar QA IA</strong> para avaliar fidelidade de cor,
                            tecido, detalhes, faceless e anatomia.
                          </p>
                        </div>
                      )}

                      {job.lastError && (
                        <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 flex items-start gap-2 text-xs text-rose-200">
                          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                          <span>{job.lastError}</span>
                        </div>
                      )}
                    </div>

                    {/* Action Buttons */}
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isUploading}
                          onClick={() => void handleManualUpload(job)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-medium transition-colors disabled:opacity-50"
                        >
                          <Upload className="w-3.5 h-3.5 text-zinc-300" />
                          {isUploading ? 'Enviando...' : 'Upload manual'}
                        </button>

                        <button
                          type="button"
                          disabled={!frameAbs || isQaRunning}
                          onClick={() => void handleRunQa(job)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 disabled:bg-zinc-900 disabled:text-zinc-600 disabled:border-zinc-800 border border-sky-500/35 text-sky-200 text-xs font-semibold transition-colors"
                        >
                          {isQaRunning ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5" />
                          )}
                          {isQaRunning ? 'Avaliando...' : 'Rodar QA IA'}
                        </button>

                        <button
                          type="button"
                          disabled={!frameAbs || job.status === 'approved'}
                          onClick={() => void handleApprove(job)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-zinc-900 disabled:text-zinc-600 disabled:border disabled:border-zinc-800 text-zinc-950 text-xs font-semibold transition-colors"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Aprovar
                        </button>

                        <button
                          type="button"
                          onClick={() => openRetryModal(job)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 text-xs font-semibold transition-colors"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Refazer (Retry)
                        </button>
                      </div>

                      {/* Attempts history toggle */}
                      {job.attempts.length > 0 && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedHistory((prev) => ({
                                ...prev,
                                [job.id]: !prev[job.id],
                              }))
                            }
                            className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200"
                          >
                            {historyOpen ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                            Histórico de tentativas ({job.attempts.length})
                          </button>

                          {historyOpen && (
                            <div className="mt-2 space-y-1.5 rounded-xl bg-zinc-950/80 border border-zinc-800/80 p-2.5 text-[11px]">
                              {job.attempts.map((att) => (
                                <div
                                  key={att.attempt}
                                  className="flex items-center justify-between gap-2 py-1 border-b border-zinc-800/60 last:border-none"
                                >
                                  <span className="font-mono text-zinc-300">
                                    v{att.attempt}
                                    {att.retryInstruction ? ` · ${att.retryInstruction}` : ''}
                                  </span>
                                  <span className="shrink-0">
                                    {att.qaResult ? (
                                      <QaStatusBadge
                                        status={att.qaResult.status}
                                        score={att.qaResult.score}
                                      />
                                    ) : att.error ? (
                                      <span className="text-rose-400">{att.error}</span>
                                    ) : (
                                      <span className="text-zinc-500">Sem QA</span>
                                    )}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Lightbox Zoom Modal */}
      <Modal
        open={Boolean(lightbox)}
        onClose={() => setLightbox(null)}
        title={lightbox ? `Comparação — ${lightbox.title}` : ''}
        size="xl"
      >
        {lightbox && (
          <div
            className={`grid gap-4 ${
              lightbox.mode === 'side-by-side' && lightbox.realPath && lightbox.framePath
                ? 'grid-cols-1 md:grid-cols-2'
                : 'grid-cols-1'
            }`}
          >
            {(lightbox.mode === 'side-by-side' || lightbox.mode === 'real') &&
              lightbox.realPath && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-zinc-300 text-center">Foto Real</p>
                  <div className="rounded-xl overflow-hidden bg-zinc-950 border border-zinc-800 flex justify-center max-h-[70vh]">
                    <MediaImage
                      absolutePath={lightbox.realPath}
                      alt="Foto real ampliada"
                      className="max-h-[70vh] w-auto object-contain"
                    />
                  </div>
                </div>
              )}

            {(lightbox.mode === 'side-by-side' || lightbox.mode === 'frame') &&
              lightbox.framePath && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-emerald-300 text-center">
                    Frame Gerado
                  </p>
                  <div className="rounded-xl overflow-hidden bg-zinc-950 border border-zinc-800 flex justify-center max-h-[70vh]">
                    <MediaImage
                      absolutePath={lightbox.framePath}
                      alt="Frame gerado ampliado"
                      className="max-h-[70vh] w-auto object-contain"
                    />
                  </div>
                </div>
              )}
          </div>
        )}
      </Modal>

      {/* Retry Modal with Custom English Instruction */}
      <Modal
        open={Boolean(retryTarget)}
        onClose={() => setRetryTarget(null)}
        title={
          retryTarget
            ? `Refazer Frame — ${retryTarget.color} (${TAKE_LABELS[retryTarget.take]})`
            : ''
        }
        subtitle="Opcionalmente informe uma instrução objetiva em inglês para corrigir o próximo frame."
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setRetryTarget(null)}
              className="px-3.5 py-2 rounded-xl text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={submittingRetry}
              onClick={() => void handleConfirmRetry()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-semibold transition-colors disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {submittingRetry ? 'Agendando...' : 'Confirmar Retry'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-zinc-200">
              Instrução de ajuste em inglês (opcional)
            </span>
            <textarea
              rows={4}
              value={retryInstruction}
              onChange={(e) => setRetryInstruction(e.target.value)}
              placeholder="Ex: Make the burgundy fabric slightly darker and matte; keep camera strictly below the chin with natural hand posture."
              className="w-full px-3 py-2.5 rounded-xl text-xs font-mono studio-input resize-none"
            />
          </label>

          <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={resetAttempts}
              onChange={(e) => setResetAttempts(e.target.checked)}
              className="accent-rose-500 rounded"
            />
            Resetar contador de tentativas (permite rodar novos ciclos automáticos)
          </label>
        </div>
      </Modal>
    </div>
  );
}
