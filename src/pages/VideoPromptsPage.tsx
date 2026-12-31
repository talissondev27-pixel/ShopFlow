import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckSquare,
  Clapperboard,
  Copy,
  Download,
  Film,
  Maximize2,
  PlusCircle,
  Save,
  Scissors,
} from 'lucide-react';
import type {
  GenerationJob,
  ProductProject,
  VideoDuration,
  VideoPreset,
} from '@shared/types';
import {
  TAKE_LABELS,
  VIDEO_PRESET_LABELS,
  VIDEO_PRESETS,
} from '@shared/types';
import { EmptyState } from '../components/EmptyState';
import { MediaImage } from '../components/MediaImage';
import { Modal } from '../components/Modal';
import { ModelAngleBadge, QaStatusBadge } from '../components/StatusBadge';
import type { ToastType } from '../components/Toast';

interface VideoPromptsPageProps {
  project: ProductProject | null;
  mediaPaths: Record<string, string>;
  onProjectUpdated: (project: ProductProject) => void;
  onNavigateToReview: () => void;
  onNavigateToNewProduct: () => void;
  onOpenAutoEditor?: () => void;
  onNotify: (type: ToastType, title: string, description?: string) => void;
}

export function VideoPromptsPage({
  project,
  mediaPaths,
  onProjectUpdated,
  onNavigateToReview,
  onNavigateToNewProduct,
  onOpenAutoEditor,
  onNotify,
}: VideoPromptsPageProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [updatingJobId, setUpdatingJobId] = useState<string | null>(null);
  const [customActionDrafts, setCustomActionDrafts] = useState<Record<string, string>>({});
  const [zoomJob, setZoomJob] = useState<{ title: string; absPath: string } | null>(null);

  const approvedJobs = useMemo(
    () => (project ? project.jobs.filter((j) => j.status === 'approved') : []),
    [project]
  );

  if (!project) {
    return (
      <div className="p-6 max-w-5xl mx-auto animate-studio-in">
        <EmptyState
          icon={Clapperboard}
          title="Nenhum produto selecionado"
          description="Crie um produto e aprove os frames gerados para liberar os prompts prontos para o Veo 3.1."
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

  if (approvedJobs.length === 0) {
    return (
      <div className="p-6 max-w-5xl mx-auto animate-studio-in">
        <EmptyState
          icon={Clapperboard}
          title="Nenhum frame aprovado ainda"
          description={`Aprove os frames de "${activeProject.name}" na tela de Revisão para gerar e copiar os prompts de vídeo Veo 3.1.`}
          action={
            <button
              type="button"
              onClick={onNavigateToReview}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold transition-colors"
            >
              <CheckSquare className="w-4 h-4" />
              Ir para Revisão
            </button>
          }
        />
      </div>
    );
  }

  async function handleCopySingle(job: GenerationJob) {
    await window.studioApi.copyToClipboard(job.videoPrompt);
    setCopiedId(job.id);
    setTimeout(() => setCopiedId((prev) => (prev === job.id ? null : prev)), 2000);
  }

  async function handleCopyAll() {
    const combined = approvedJobs
      .map(
        (job, idx) =>
          `=== ${idx + 1}. ${activeProject.name} | ${job.color} | ${TAKE_LABELS[job.take]} (${job.videoDuration}s · ${VIDEO_PRESET_LABELS[job.videoPreset]}) ===\n${job.videoPrompt}`
      )
      .join('\n\n');
    await window.studioApi.copyToClipboard(combined);
    setCopiedAll(true);
    onNotify('success', `${approvedJobs.length} prompt(s) copiados para a área de transferência`);
    setTimeout(() => setCopiedAll(false), 2000);
  }

  async function handleExportTxt() {
    setExporting(true);
    try {
      const res = await window.studioApi.exportVideoPrompts(activeProject.slug);
      if (res.saved) {
        onNotify('success', 'Arquivo .txt exportado', res.filePath);
      }
    } catch (err) {
      onNotify(
        'error',
        'Erro ao exportar prompts',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setExporting(false);
    }
  }

  async function updateVideoConfig(
    job: GenerationJob,
    patch: {
      videoPreset?: VideoPreset;
      videoDuration?: VideoDuration;
      videoCustomAction?: string;
    }
  ) {
    setUpdatingJobId(job.id);
    try {
      const updated = await window.studioApi.updateJobVideoConfig(
        activeProject.slug,
        job.id,
        patch
      );
      onProjectUpdated(updated);
    } catch (err) {
      onNotify(
        'error',
        'Erro ao atualizar configuração de vídeo',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setUpdatingJobId(null);
    }
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-5 animate-studio-in pb-10">
      {/* Header & Global Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-lg font-bold text-zinc-100 tracking-tight">
              Prompts de Vídeo — {activeProject.name}
            </h2>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-xs font-semibold">
              {approvedJobs.length} aprovado(s)
            </span>
          </div>
          <p className="text-xs text-zinc-400 mt-1">
            Configurados para <strong className="text-zinc-200">Veo 3.1 - Lite [Lower Priority]</strong>{' '}
            · mudo · plano único · 1 cor por clipe · sem rosto.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenAutoEditor && (
            <button
              type="button"
              onClick={onOpenAutoEditor}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/40 text-sky-200 text-xs font-semibold transition-colors"
            >
              <Film className="w-3.5 h-3.5 text-sky-400" />
              Abrir no Auto-Editor
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleCopyAll()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 text-zinc-100 text-xs font-semibold transition-colors"
          >
            {copiedAll ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                Todos Copiados
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-rose-400" />
                Copiar Todos
              </>
            )}
          </button>

          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExportTxt()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 disabled:opacity-50 text-white text-xs font-semibold shadow-sm shadow-rose-500/20 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            {exporting ? 'Exportando...' : 'Exportar .txt'}
          </button>
        </div>
      </div>

      {/* Approved Job Prompt Cards */}
      <div className="space-y-4">
        {approvedJobs.map((job) => {
          const thumbPath = job.generatedFramePath
            ? mediaPaths[job.generatedFramePath]
            : mediaPaths[job.realPhotoPath];
          const isCopied = copiedId === job.id;
          const isUpdating = updatingJobId === job.id;
          const customDraft = customActionDrafts[job.id] ?? job.videoCustomAction ?? '';

          return (
            <article
              key={job.id}
              className="studio-card rounded-2xl p-4 grid grid-cols-1 lg:grid-cols-12 gap-4"
            >
              {/* Thumbnail */}
              <div className="lg:col-span-3 flex flex-col gap-2">
                <div
                  onClick={() =>
                    thumbPath &&
                    setZoomJob({
                      title: `${job.color} · ${TAKE_LABELS[job.take]}`,
                      absPath: thumbPath,
                    })
                  }
                  className="relative aspect-[3/4] max-h-72 rounded-xl overflow-hidden bg-zinc-950 border border-emerald-500/30 group cursor-zoom-in"
                >
                  <MediaImage
                    absolutePath={thumbPath}
                    alt={`${job.color} — ${TAKE_LABELS[job.take]}`}
                  />
                  {thumbPath && (
                    <span className="absolute top-2 right-2 p-1.5 rounded-lg bg-zinc-950/80 border border-zinc-700 text-zinc-200 opacity-0 group-hover:opacity-100 transition-opacity">
                      <Maximize2 className="w-3.5 h-3.5" />
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 px-0.5">
                  <ModelAngleBadge angle={job.modelAngle} size="xs" />
                  {job.qaResult && (
                    <QaStatusBadge status={job.qaResult.status} score={job.qaResult.score} />
                  )}
                </div>
              </div>

              {/* Controls & Live Veo 3.1 Prompt */}
              <div className="lg:col-span-9 flex flex-col justify-between gap-3.5">
                {/* Title + Controls row */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-zinc-100 flex flex-wrap items-center gap-2">
                      <span>
                        {job.color}{' '}
                        <span className="text-zinc-500 font-normal">·</span>{' '}
                        <span className="text-zinc-200 font-semibold">
                          {job.sceneTitle ? job.sceneTitle : TAKE_LABELS[job.take]}
                        </span>
                      </span>
                      {job.sceneTitle && (
                        <span className="px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-800 text-[10px] font-medium text-zinc-400">
                          {job.sceneOrder ? `#${job.sceneOrder} · ` : ''}
                          {TAKE_LABELS[job.take]}
                        </span>
                      )}
                    </h3>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-950 border border-zinc-800 text-[10px] font-mono text-sky-300">
                        <Film className="w-3 h-3" />
                        Veo 3.1 - Lite [Lower Priority]
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-zinc-950 border border-zinc-800 text-[10px] text-zinc-400">
                        Mudo · Plano único · 1 cor por clipe
                      </span>
                    </div>
                  </div>

                  {/* Preset Selector + Duration Toggle */}
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      disabled={isUpdating}
                      value={job.videoPreset}
                      onChange={(e) =>
                        void updateVideoConfig(job, {
                          videoPreset: e.target.value as VideoPreset,
                        })
                      }
                      className="px-3 py-1.5 rounded-xl text-xs studio-input"
                    >
                      {VIDEO_PRESETS.map((preset) => (
                        <option key={preset} value={preset}>
                          {VIDEO_PRESET_LABELS[preset]}
                        </option>
                      ))}
                    </select>

                    {job.targetCutDurationSec !== undefined && job.targetCutDurationSec > 0 && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[11px] font-semibold font-mono">
                        <Scissors className="w-3 h-3" />
                        Corte sugerido: {job.targetCutDurationSec}s
                      </span>
                    )}

                    <div className="inline-flex rounded-xl bg-zinc-950 border border-zinc-800 p-0.5">
                      {([6, 8] as VideoDuration[]).map((dur) => {
                        const active = job.videoDuration === dur;
                        return (
                          <button
                            key={dur}
                            type="button"
                            disabled={isUpdating}
                            onClick={() => void updateVideoConfig(job, { videoDuration: dur })}
                            className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                              active
                                ? 'bg-rose-500 text-white'
                                : 'text-zinc-400 hover:text-zinc-100'
                            }`}
                          >
                            {dur}s
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Custom action input when preset === 'custom' */}
                {job.videoPreset === 'custom' && (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={customDraft}
                      onChange={(e) =>
                        setCustomActionDrafts((prev) => ({
                          ...prev,
                          [job.id]: e.target.value,
                        }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          void updateVideoConfig(job, {
                            videoCustomAction: customDraft.trim(),
                          });
                        }
                      }}
                      placeholder="Descreva a ação customizada em inglês (ex: slowly smooths the waistband with both hands and turns slightly)..."
                      className="flex-1 px-3 py-2 rounded-xl text-xs studio-input"
                    />
                    <button
                      type="button"
                      disabled={isUpdating}
                      onClick={() =>
                        void updateVideoConfig(job, {
                          videoCustomAction: customDraft.trim(),
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-medium shrink-0 transition-colors"
                    >
                      <Save className="w-3.5 h-3.5 text-rose-400" />
                      Aplicar
                    </button>
                  </div>
                )}

                {/* Live Prompt Output Box */}
                <div className="rounded-xl bg-zinc-950/90 border border-zinc-800/90 p-3.5 flex-1">
                  <pre className="text-xs font-mono text-zinc-200 whitespace-pre-wrap leading-relaxed">
                    {job.videoPrompt}
                  </pre>
                </div>

                {/* Bottom Action Row */}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono text-zinc-500 truncate">
                    Frame: {job.generatedFramePath ?? '—'}
                  </span>

                  <button
                    type="button"
                    onClick={() => void handleCopySingle(job)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                      isCopied
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'bg-rose-500 hover:bg-rose-400 text-white'
                    }`}
                  >
                    {isCopied ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        Prompt Copiado!
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copiar Prompt
                      </>
                    )}
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {/* Lightbox Modal */}
      <Modal
        open={Boolean(zoomJob)}
        onClose={() => setZoomJob(null)}
        title={zoomJob?.title}
        size="lg"
      >
        {zoomJob && (
          <div className="flex justify-center bg-zinc-950 rounded-xl overflow-hidden border border-zinc-800 max-h-[72vh]">
            <MediaImage
              absolutePath={zoomJob.absPath}
              alt={zoomJob.title}
              className="max-h-[72vh] w-auto object-contain"
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
