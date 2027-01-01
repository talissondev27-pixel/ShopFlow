import { useMemo, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  Camera,
  Check,
  Clock,
  Copy,
  Download,
  Eye,
  Film,
  FolderOpen,
  Hand,
  Layers,
  Loader2,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import type {
  ExtractFormatProgress,
  FormatCategory,
  FormatSummary,
  VideoFormatBlueprint,
} from '@shared/types';
import { TAKE_LABELS } from '@shared/types';
import { EmptyState } from '../components/EmptyState';
import { MediaImage } from '../components/MediaImage';
import { Modal } from '../components/Modal';
import type { ToastType } from '../components/Toast';

interface FormatsPageProps {
  formats: FormatSummary[];
  extractProgress: ExtractFormatProgress | null;
  onFormatsChanged: () => Promise<void> | void;
  onUseFormat: (slug: string) => void;
  onNotify: (type: ToastType, title: string, description?: string) => void;
}

const CATEGORY_BADGE_LABELS: Record<FormatCategory, string> = {
  pov_produto: 'POV Produto',
  moda_faceless_multicor: 'Moda Faceless Multi-Cor',
  espelho_continuo: 'Espelho Faceless Contínuo',
  custom: 'Customizado',
};

const CATEGORY_BADGE_CLASSES: Record<FormatCategory, string> = {
  pov_produto: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
  moda_faceless_multicor: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
  espelho_continuo: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
  custom: 'bg-zinc-800 text-zinc-300 border-zinc-700/80',
};

const EXTRACT_STAGES: Array<{
  key: ExtractFormatProgress['stage'];
  label: string;
}> = [
  { key: 'probing', label: 'Analisando vídeo' },
  { key: 'detecting_cuts', label: 'Detectando cortes' },
  { key: 'extracting_frames', label: 'Extraindo frames' },
  { key: 'analyzing_ai', label: 'Gerando prompts (IA)' },
  { key: 'saving', label: 'Salvando blueprint' },
  { key: 'done', label: 'Concluído' },
];

function basename(filePath: string): string {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0s';
  return seconds % 1 === 0 ? `${seconds}s` : `${seconds.toFixed(1)}s`;
}

function renderTemplateWithHighlights(template: string): ReactNode[] {
  const parts = template.split(/(\{\{[A-Z0-9_]+\}\})/g);
  return parts.map((part, idx) => {
    if (/^\{\{[A-Z0-9_]+\}\}$/.test(part)) {
      return (
        <span
          key={`${part}-${idx}`}
          className="inline-block px-1 py-0.2 mx-0.5 rounded bg-rose-500/20 border border-rose-500/35 text-rose-200 font-semibold"
        >
          {part}
        </span>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function FormatsPage({
  formats,
  extractProgress,
  onFormatsChanged,
  onUseFormat,
  onNotify,
}: FormatsPageProps) {
  const [selectedVideoPath, setSelectedVideoPath] = useState<string | null>(null);
  const [customName, setCustomName] = useState('');
  const [extracting, setExtracting] = useState(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<FormatCategory | 'all'>('all');

  // Detail modal state
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailBlueprint, setDetailBlueprint] = useState<VideoFormatBlueprint | null>(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editScriptSkeleton, setEditScriptSkeleton] = useState('');
  const [savingDetail, setSavingDetail] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Delete modal state
  const [formatToDelete, setFormatToDelete] = useState<FormatSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filteredFormats = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return formats.filter((f) => {
      if (categoryFilter !== 'all' && f.category !== categoryFilter) return false;
      if (!query) return true;
      return (
        f.name.toLowerCase().includes(query) ||
        f.description.toLowerCase().includes(query) ||
        CATEGORY_BADGE_LABELS[f.category].toLowerCase().includes(query)
      );
    });
  }, [formats, searchQuery, categoryFilter]);

  const activeStageIndex = useMemo(() => {
    if (!extractProgress) return -1;
    if (extractProgress.stage === 'error') return -1;
    return EXTRACT_STAGES.findIndex((s) => s.key === extractProgress.stage);
  }, [extractProgress]);

  async function handlePickVideo() {
    try {
      const res = await window.studioApi.pickVideos({
        multiple: false,
        title: 'Selecionar vídeo viral de referência (.mp4, .webm, .mov)',
      });
      if (res.canceled || res.paths.length === 0) return;
      setSelectedVideoPath(res.paths[0]);
    } catch (err) {
      onNotify(
        'error',
        'Erro ao selecionar vídeo',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async function handleExtract() {
    if (!selectedVideoPath) {
      onNotify('warning', 'Selecione um vídeo de referência primeiro');
      return;
    }

    setExtracting(true);
    try {
      const res = await window.studioApi.extractFormatFromVideo(
        selectedVideoPath,
        customName.trim() || undefined
      );
      if (!res.ok || !res.data) {
        onNotify(
          'error',
          'Falha ao extrair formato',
          res.error ?? 'Verifique se o FFmpeg e o Antigravity CLI estão configurados.'
        );
        return;
      }

      onNotify(
        'success',
        `Formato "${res.data.name}" extraído`,
        `${res.data.scenes.length} cena(s) prontas na biblioteca.`
      );
      setSelectedVideoPath(null);
      setCustomName('');
      await onFormatsChanged();
      openDetailWithBlueprint(res.data);
    } catch (err) {
      onNotify(
        'error',
        'Erro durante extração',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setExtracting(false);
    }
  }

  function openDetailWithBlueprint(bp: VideoFormatBlueprint) {
    setDetailBlueprint(bp);
    setEditName(bp.name);
    setEditDescription(bp.description);
    setEditScriptSkeleton(bp.scriptSkeleton);
    setDetailOpen(true);
  }

  async function handleViewScenes(slug: string) {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailBlueprint(null);
    try {
      const bp = await window.studioApi.getFormat(slug);
      if (!bp) {
        onNotify('error', 'Formato não encontrado');
        setDetailOpen(false);
        return;
      }
      openDetailWithBlueprint(bp);
    } catch (err) {
      onNotify(
        'error',
        'Erro ao carregar formato',
        err instanceof Error ? err.message : String(err)
      );
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleSaveDetail() {
    if (!detailBlueprint) return;
    if (!editName.trim()) {
      onNotify('warning', 'O nome do formato não pode ficar vazio');
      return;
    }

    setSavingDetail(true);
    try {
      const payload: VideoFormatBlueprint = {
        ...detailBlueprint,
        name: editName.trim(),
        description: editDescription.trim(),
        scriptSkeleton: editScriptSkeleton,
      };
      const res = await window.studioApi.saveFormat(payload);
      if (!res.ok || !res.data) {
        onNotify('error', 'Erro ao salvar formato', res.error);
        return;
      }
      setDetailBlueprint(res.data);
      setEditName(res.data.name);
      setEditDescription(res.data.description);
      setEditScriptSkeleton(res.data.scriptSkeleton);
      await onFormatsChanged();
      onNotify('success', 'Formato atualizado');
    } catch (err) {
      onNotify(
        'error',
        'Erro ao salvar alterações',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setSavingDetail(false);
    }
  }

  async function handleCopyText(key: string, text: string, label: string) {
    await window.studioApi.copyToClipboard(text);
    setCopiedKey(key);
    onNotify('success', `${label} copiado`);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
  }

  async function handleConfirmDelete() {
    if (!formatToDelete) return;
    setDeleting(true);
    try {
      const res = await window.studioApi.deleteFormat(formatToDelete.slug);
      if (!res.ok) {
        onNotify('error', 'Não foi possível excluir formato', res.error);
        return;
      }
      onNotify('info', `Formato "${formatToDelete.name}" excluído`);
      if (detailBlueprint?.slug === formatToDelete.slug) {
        setDetailOpen(false);
        setDetailBlueprint(null);
      }
      setFormatToDelete(null);
      await onFormatsChanged();
    } catch (err) {
      onNotify(
        'error',
        'Erro ao excluir formato',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setDeleting(false);
    }
  }

  const showProgressBar = extracting || (extractProgress && extractProgress.stage !== 'done');

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6 animate-studio-in pb-10">
      {/* Header */}
      <div>
        <div className="flex items-center gap-2.5">
          <h2 className="text-lg font-bold text-zinc-100 tracking-tight">
            Formatos &amp; Extrator Viral
          </h2>
          <span className="px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/35 text-rose-300 text-[11px] font-semibold">
            Passo 1–2
          </span>
        </div>
        <p className="text-xs text-zinc-400 mt-1">
          Disseque qualquer vídeo viral em blueprints reutilizáveis com cenas, cortes, prompts de
          imagem/vídeo e esqueleto de roteiro.
        </p>
      </div>

      {/* Hero Extractor Card */}
      <section className="studio-card rounded-2xl p-5 border border-rose-500/25 bg-gradient-to-br from-zinc-900/90 via-zinc-900/75 to-rose-950/20 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/35 flex items-center justify-center text-rose-400 shrink-0">
              <Wand2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-zinc-100">
                Extrair Formato de Vídeo Viral
              </h3>
              <p className="text-xs text-zinc-400 mt-0.5 max-w-2xl leading-relaxed">
                Envie um vídeo de referência (<span className="font-mono text-zinc-300">.mp4</span>,{' '}
                <span className="font-mono text-zinc-300">.webm</span> ou{' '}
                <span className="font-mono text-zinc-300">.mov</span>). O ShopFlow detecta os
                cortes, extrai keyframes e usa o Antigravity CLI para criar prompts parametrizados
                com <span className="font-mono text-rose-300">{'{{PRODUCT}}'}</span> e{' '}
                <span className="font-mono text-rose-300">{'{{COLOR}}'}</span>.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-5 space-y-1.5">
            <span className="text-[11px] font-medium text-zinc-400">Vídeo de referência</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={extracting}
                onClick={() => void handlePickVideo()}
                className="flex-1 min-w-0 flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-zinc-950/90 hover:bg-zinc-950 border border-dashed border-zinc-700 hover:border-rose-500/50 text-xs transition-colors disabled:opacity-50"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Upload className="w-4 h-4 text-rose-400 shrink-0" />
                  <span
                    className={`truncate ${
                      selectedVideoPath ? 'text-zinc-100 font-medium' : 'text-zinc-400'
                    }`}
                  >
                    {selectedVideoPath
                      ? basename(selectedVideoPath)
                      : 'Escolher vídeo (.mp4 / .webm / .mov)...'}
                  </span>
                </span>
              </button>
              {selectedVideoPath && !extracting && (
                <button
                  type="button"
                  onClick={() => setSelectedVideoPath(null)}
                  title="Remover vídeo selecionado"
                  className="p-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-zinc-100 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <label className="md:col-span-4 space-y-1.5">
            <span className="text-[11px] font-medium text-zinc-400">
              Nome personalizado (opcional)
            </span>
            <input
              type="text"
              disabled={extracting}
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="Ex: POV Unboxing Rápido 12s"
              className="w-full px-3 py-2.5 rounded-xl text-xs studio-input disabled:opacity-50"
            />
          </label>

          <div className="md:col-span-3">
            <button
              type="button"
              disabled={!selectedVideoPath || extracting}
              onClick={() => void handleExtract()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-rose-500 hover:bg-rose-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-white text-xs font-semibold shadow-lg shadow-rose-500/20 disabled:shadow-none transition-all"
            >
              {extracting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Extraindo...
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  Extrair Prompts (Antigravity CLI)
                </>
              )}
            </button>
          </div>
        </div>

        {/* Live Progress */}
        {showProgressBar && extractProgress && (
          <div className="rounded-xl bg-zinc-950/90 border border-zinc-800 p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs">
                {extractProgress.stage === 'error' ? (
                  <span className="w-2 h-2 rounded-full bg-rose-500" />
                ) : extractProgress.stage === 'done' ? (
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                ) : (
                  <Loader2 className="w-3.5 h-3.5 text-sky-400 animate-spin" />
                )}
                <span
                  className={
                    extractProgress.stage === 'error'
                      ? 'text-rose-300 font-medium'
                      : 'text-zinc-200 font-medium'
                  }
                >
                  {extractProgress.message}
                </span>
              </div>
              <span className="text-[11px] font-mono text-zinc-400">
                {Math.round(extractProgress.percent)}%
              </span>
            </div>

            <div className="h-2 rounded-full bg-zinc-900 overflow-hidden border border-zinc-800/80">
              <div
                className={`h-full transition-all duration-300 ${
                  extractProgress.stage === 'error'
                    ? 'bg-rose-500'
                    : extractProgress.stage === 'done'
                    ? 'bg-emerald-500'
                    : 'bg-gradient-to-r from-rose-500 to-sky-400'
                }`}
                style={{ width: `${Math.max(2, Math.min(100, extractProgress.percent))}%` }}
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {EXTRACT_STAGES.map((stage, idx) => {
                const isCurrent = extractProgress.stage === stage.key;
                const isCompleted = activeStageIndex > idx || extractProgress.stage === 'done';
                return (
                  <span
                    key={stage.key}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-medium border transition-colors ${
                      isCurrent
                        ? 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                        : isCompleted
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        : 'bg-zinc-900 text-zinc-500 border-zinc-800'
                    }`}
                  >
                    {stage.label}
                  </span>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Library Header & Filters */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-zinc-100">
              Biblioteca de Formatos{' '}
              <span className="text-zinc-500 font-normal">({filteredFormats.length})</span>
            </h3>
            <p className="text-[11px] text-zinc-400 mt-0.5">
              Selecione um blueprint pronto para pré-carregar cenas e roteiro em Novo Produto.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar formato..."
                className="pl-8 pr-3 py-1.5 rounded-xl text-xs studio-input w-48"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 bg-zinc-950/70 p-1 rounded-xl border border-zinc-800/80">
              {(['all', 'pov_produto', 'moda_faceless_multicor', 'espelho_continuo', 'custom'] as const).map(
                (cat) => {
                  const active = categoryFilter === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                        active
                          ? 'bg-rose-500 text-white'
                          : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      {cat === 'all' ? 'Todos' : CATEGORY_BADGE_LABELS[cat]}
                    </button>
                  );
                }
              )}
            </div>
          </div>
        </div>

        {/* Cards Grid */}
        {filteredFormats.length === 0 ? (
          <EmptyState
            icon={Layers}
            title={
              formats.length === 0
                ? 'Nenhum formato na biblioteca ainda'
                : 'Nenhum formato corresponde ao filtro'
            }
            description={
              formats.length === 0
                ? 'Envie um vídeo viral acima para extrair seu primeiro blueprint reutilizável.'
                : 'Tente limpar a busca ou escolher outra categoria.'
            }
            compact
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredFormats.map((fmt) => (
              <article
                key={fmt.slug}
                className="studio-card rounded-2xl overflow-hidden flex flex-col hover:border-zinc-700 transition-colors"
              >
                {/* Thumbnail */}
                <div className="relative h-40 bg-zinc-950 border-b border-zinc-800/80 overflow-hidden">
                  {fmt.thumbnailPath ? (
                    <MediaImage
                      absolutePath={fmt.thumbnailPath}
                      alt={fmt.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-zinc-950 via-zinc-900 to-zinc-950 text-zinc-500">
                      <Film className="w-7 h-7 text-rose-500/60" />
                      <span className="text-[11px] font-medium">{fmt.scenesCount} cenas</span>
                    </div>
                  )}

                  {/* Top Badges */}
                  <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border backdrop-blur-sm ${CATEGORY_BADGE_CLASSES[fmt.category]}`}
                    >
                      {CATEGORY_BADGE_LABELS[fmt.category]}
                    </span>

                    {fmt.isBuiltin && (
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 backdrop-blur-sm">
                        builtin
                      </span>
                    )}
                  </div>

                  {/* Bottom Stats */}
                  <div className="absolute bottom-2 left-2.5 flex items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-950/85 border border-zinc-700/80 text-[10px] font-mono text-zinc-200 backdrop-blur-sm">
                      <Clock className="w-3 h-3 text-amber-400" />
                      {formatDuration(fmt.totalDurationSec)}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-950/85 border border-zinc-700/80 text-[10px] font-mono text-zinc-200 backdrop-blur-sm">
                      <Layers className="w-3 h-3 text-sky-400" />
                      {fmt.scenesCount} cena{fmt.scenesCount === 1 ? '' : 's'}
                    </span>
                  </div>
                </div>

                {/* Content */}
                <div className="p-4 flex-1 flex flex-col gap-3">
                  <div className="flex-1 space-y-1">
                    <h4 className="text-sm font-bold text-zinc-100 leading-snug line-clamp-1">
                      {fmt.name}
                    </h4>
                    <p className="text-xs text-zinc-400 leading-relaxed line-clamp-2">
                      {fmt.description || 'Sem descrição adicionada.'}
                    </p>
                  </div>

                  {/* Actions */}
                  <div className="flex flex-col gap-2 pt-2 border-t border-zinc-800/70">
                    <button
                      type="button"
                      onClick={() => onUseFormat(fmt.slug)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold transition-colors"
                    >
                      Usar este Formato
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleViewScenes(fmt.slug)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-800/90 hover:bg-zinc-700 text-zinc-200 text-xs font-medium transition-colors"
                      >
                        <Eye className="w-3.5 h-3.5 text-sky-400" />
                        Ver cenas
                      </button>

                      <button
                        type="button"
                        disabled={Boolean(fmt.isBuiltin)}
                        title={
                          fmt.isBuiltin
                            ? 'Formatos padrão (builtin) não podem ser excluídos'
                            : 'Excluir formato'
                        }
                        onClick={() => setFormatToDelete(fmt)}
                        className="px-2.5 py-1.5 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-rose-400 hover:border-rose-500/35 hover:bg-rose-500/10 disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Detail / Edit Blueprint Modal */}
      <Modal
        open={detailOpen}
        onClose={() => !savingDetail && setDetailOpen(false)}
        title={detailBlueprint ? detailBlueprint.name : 'Carregando formato...'}
        subtitle={
          detailBlueprint
            ? `${CATEGORY_BADGE_LABELS[detailBlueprint.category]} · ${detailBlueprint.scenes.length} cena(s) · ${formatDuration(detailBlueprint.totalDurationSec)}`
            : undefined
        }
        size="xl"
        footer={
          detailBlueprint ? (
            <div className="w-full flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={savingDetail}
                onClick={() => void handleSaveDetail()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-zinc-100 text-xs font-semibold transition-colors"
              >
                {savingDetail ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5 text-emerald-400" />
                )}
                {savingDetail ? 'Salvando...' : 'Salvar Alterações'}
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDetailOpen(false)}
                  className="px-3.5 py-2 rounded-xl text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition-colors"
                >
                  Fechar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const slug = detailBlueprint.slug;
                    setDetailOpen(false);
                    onUseFormat(slug);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold transition-colors"
                >
                  Usar este Formato
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : undefined
        }
      >
        {detailLoading || !detailBlueprint ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-zinc-400">
            <Loader2 className="w-5 h-5 animate-spin text-rose-400" />
            Carregando cenas e templates...
          </div>
        ) : (
          <div className="space-y-5">
            {/* Editable Metadata */}
            <div className="rounded-xl bg-zinc-950/70 border border-zinc-800 p-4 space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-[11px] font-medium text-zinc-400">Nome do formato</span>
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl text-xs studio-input"
                  />
                </label>

                <div className="space-y-1">
                  <span className="text-[11px] font-medium text-zinc-400">
                    Estilo de áudio &amp; ritmo
                  </span>
                  <div className="px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-xs text-zinc-300 truncate">
                    {detailBlueprint.audioStyle || '—'} ·{' '}
                    <span className="text-zinc-400">
                      {detailBlueprint.cutRhythmSummary || 'Ritmo livre'}
                    </span>
                  </div>
                </div>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-zinc-400">Descrição</span>
                <textarea
                  rows={2}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-xs studio-input resize-none"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-zinc-400">
                    Esqueleto de Roteiro (Script Skeleton)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyText('skeleton', editScriptSkeleton, 'Esqueleto de roteiro')
                    }
                    className="inline-flex items-center gap-1 text-[11px] text-sky-400 hover:text-sky-300"
                  >
                    {copiedKey === 'skeleton' ? (
                      <>
                        <Check className="w-3 h-3" /> Copiado
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" /> Copiar
                      </>
                    )}
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={editScriptSkeleton}
                  onChange={(e) => setEditScriptSkeleton(e.target.value)}
                  placeholder="Ex: Olha o caimento dessa {{PRODUCT}} no corpo..."
                  className="w-full px-3 py-2 rounded-xl text-xs font-mono studio-input resize-y"
                />
              </label>
            </div>

            {/* Ordered Scenes */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Cenas Ordenadas ({detailBlueprint.scenes.length})
                  </h4>
                  <span className="text-[11px] text-zinc-500">
                    Variáveis como{' '}
                    <span className="font-mono text-rose-300">{'{{PRODUCT}}'}</span> e{' '}
                    <span className="font-mono text-rose-300">{'{{COLOR}}'}</span> são substituídas
                    ao criar o produto.
                  </span>
                </div>

                {detailBlueprint.scenes.some((s) => Boolean(s.sampleFrameAbsolutePath)) && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const firstPath = detailBlueprint.scenes.find(
                          (s) => s.sampleFrameAbsolutePath
                        )?.sampleFrameAbsolutePath;
                        if (!firstPath) return;
                        const dir = firstPath.replace(/[\\/][^\\/]+$/, '');
                        void window.studioApi.openPath(dir);
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-[11px] font-medium transition-colors"
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
                      Abrir pasta
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void (async () => {
                          try {
                            const res = await window.studioApi.exportAllFormatFrames(
                              detailBlueprint.slug
                            );
                            if (res.ok && res.data?.saved) {
                              onNotify(
                                'success',
                                `${res.data.count} frame(s) salvos`,
                                res.data.folderPath
                              );
                            } else if (!res.ok) {
                              onNotify('error', 'Erro ao baixar frames', res.error);
                            }
                          } catch (err) {
                            onNotify(
                              'error',
                              'Erro ao baixar frames',
                              err instanceof Error ? err.message : String(err)
                            );
                          }
                        })();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-200 text-[11px] font-semibold transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Baixar todos os frames
                    </button>
                  </div>
                )}
              </div>

              <div className="space-y-3">
                {detailBlueprint.scenes
                  .slice()
                  .sort((a, b) => a.order - b.order)
                  .map((scene) => {
                    const imgCopyKey = `img-${scene.id}`;
                    const vidCopyKey = `vid-${scene.id}`;
                    return (
                      <div
                        key={scene.id}
                        className="rounded-xl bg-zinc-950/80 border border-zinc-800/90 p-3.5 grid grid-cols-1 md:grid-cols-12 gap-4"
                      >
                        {/* Sample Frame */}
                        <div className="md:col-span-3 space-y-2">
                          <div className="aspect-[9/16] max-h-52 w-full rounded-lg overflow-hidden bg-zinc-900 border border-zinc-800">
                            <MediaImage
                              absolutePath={scene.sampleFrameAbsolutePath}
                              alt={`Cena ${scene.order}: ${scene.title}`}
                              fallbackLabel={`Cena #${scene.order}`}
                            />
                          </div>
                          <div className="flex flex-wrap gap-1">
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] font-mono">
                              Corte: {formatDuration(scene.targetDurationSec)}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-sky-300 text-[10px] font-mono">
                              Veo: {scene.suggestedVeoDuration}s
                            </span>
                          </div>
                          {scene.sampleFrameAbsolutePath && (
                            <button
                              type="button"
                              onClick={() => {
                                void (async () => {
                                  try {
                                    const res = await window.studioApi.saveFormatFrame(
                                      detailBlueprint.slug,
                                      scene.id
                                    );
                                    if (res.saved) {
                                      onNotify(
                                        'success',
                                        `Frame da cena ${scene.order} salvo`,
                                        res.filePath
                                      );
                                    }
                                  } catch (err) {
                                    onNotify(
                                      'error',
                                      'Erro ao baixar frame',
                                      err instanceof Error ? err.message : String(err)
                                    );
                                  }
                                })();
                              }}
                              className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 text-zinc-200 text-[11px] font-medium transition-colors"
                            >
                              <Download className="w-3.5 h-3.5 text-emerald-400" />
                              Baixar imagem
                            </button>
                          )}
                        </div>

                        {/* Details & Templates */}
                        <div className="md:col-span-9 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="w-6 h-6 rounded-lg bg-rose-500/20 border border-rose-500/35 text-rose-200 text-xs font-bold flex items-center justify-center">
                                {scene.order}
                              </span>
                              <h5 className="text-sm font-bold text-zinc-100">{scene.title}</h5>
                              <span className="px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-800 text-[10px] text-zinc-400 uppercase tracking-wide">
                                {scene.role}
                              </span>
                            </div>
                            <span className="text-[11px] text-zinc-400">
                              Take base:{' '}
                              <strong className="text-zinc-200">
                                {TAKE_LABELS[scene.takeHint]}
                              </strong>
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                            <div className="flex items-start gap-2 rounded-lg bg-zinc-900/70 border border-zinc-800/70 p-2">
                              <Camera className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
                              <div className="min-w-0">
                                <span className="text-zinc-500 block">Ângulo de câmera</span>
                                <span className="text-zinc-200">{scene.cameraAngle || '—'}</span>
                              </div>
                            </div>
                            <div className="flex items-start gap-2 rounded-lg bg-zinc-900/70 border border-zinc-800/70 p-2">
                              <Hand className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                              <div className="min-w-0">
                                <span className="text-zinc-500 block">Ação das mãos</span>
                                <span className="text-zinc-200">{scene.handsAction || '—'}</span>
                              </div>
                            </div>
                          </div>

                          {/* Image Prompt Template */}
                          <div className="rounded-lg bg-zinc-900/80 border border-zinc-800 p-2.5 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                                Image Prompt Template
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleCopyText(
                                    imgCopyKey,
                                    scene.imagePromptTemplate,
                                    'Template de imagem'
                                  )
                                }
                                className="inline-flex items-center gap-1 text-[10px] font-medium text-rose-300 hover:text-rose-200"
                              >
                                {copiedKey === imgCopyKey ? (
                                  <>
                                    <Check className="w-3 h-3 text-emerald-400" /> Copiado
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" /> Copiar
                                  </>
                                )}
                              </button>
                            </div>
                            <p className="text-[11px] font-mono text-zinc-200 whitespace-pre-wrap leading-relaxed">
                              {renderTemplateWithHighlights(scene.imagePromptTemplate)}
                            </p>
                          </div>

                          {/* Video Prompt Template */}
                          <div className="rounded-lg bg-zinc-900/80 border border-zinc-800 p-2.5 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                                Video Prompt Template (Veo 3.1)
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleCopyText(
                                    vidCopyKey,
                                    scene.videoPromptTemplate,
                                    'Template de vídeo'
                                  )
                                }
                                className="inline-flex items-center gap-1 text-[10px] font-medium text-sky-300 hover:text-sky-200"
                              >
                                {copiedKey === vidCopyKey ? (
                                  <>
                                    <Check className="w-3 h-3 text-emerald-400" /> Copiado
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" /> Copiar
                                  </>
                                )}
                              </button>
                            </div>
                            <p className="text-[11px] font-mono text-zinc-300 whitespace-pre-wrap leading-relaxed">
                              {renderTemplateWithHighlights(scene.videoPromptTemplate)}
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Delete Format Confirmation Modal */}
      <Modal
        open={Boolean(formatToDelete)}
        onClose={() => !deleting && setFormatToDelete(null)}
        title="Excluir formato?"
        subtitle={formatToDelete?.name}
        size="sm"
        footer={
          <>
            <button
              type="button"
              disabled={deleting}
              onClick={() => setFormatToDelete(null)}
              className="px-3.5 py-2 rounded-xl text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleConfirmDelete()}
              className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
            >
              {deleting ? 'Excluindo...' : 'Excluir formato'}
            </button>
          </>
        }
      >
        <p className="text-xs text-zinc-300 leading-relaxed">
          O blueprint e seus frames de exemplo serão removidos da biblioteca{' '}
          <span className="font-mono text-zinc-200">_FORMATOS</span>. Produtos já criados com este
          formato continuarão funcionando normalmente.
        </p>
      </Modal>
    </div>
  );
}
