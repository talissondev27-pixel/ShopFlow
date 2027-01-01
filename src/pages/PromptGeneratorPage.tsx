import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Clapperboard,
  Copy,
  Download,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Loader2,
  ShieldAlert,
  Sparkles,
  Upload,
  UserSquare2,
  Wand2,
} from 'lucide-react';
import type {
  BaseModelMetadata,
  FormatSummary,
  VideoDuration,
  VideoFormatBlueprint,
} from '@shared/types';
import { FORMAT_CATEGORY_LABELS, MODEL_ANGLES } from '@shared/types';
import { EmptyState } from '../components/EmptyState';
import { MediaImage } from '../components/MediaImage';
import type { ToastType } from '../components/Toast';
import {
  formatPromptPackText,
  generatePromptPack,
  type ProductPhotoMode,
} from '../utils/promptGenerator';

interface PromptGeneratorPageProps {
  formats: FormatSummary[];
  baseModel: BaseModelMetadata | null;
  onNavigateToFormats: () => void;
  onNavigateToModels: () => void;
  onNotify: (type: ToastType, title: string, description?: string) => void;
}

export function PromptGeneratorPage({
  formats,
  baseModel,
  onNavigateToFormats,
  onNavigateToModels,
  onNotify,
}: PromptGeneratorPageProps) {
  const [selectedSlug, setSelectedSlug] = useState<string>('');
  const [blueprint, setBlueprint] = useState<VideoFormatBlueprint | null>(null);
  const [loadingFormat, setLoadingFormat] = useState(false);

  // Inputs
  const [productName, setProductName] = useState('');
  const [colorsInput, setColorsInput] = useState('Preto');
  const [fabricNotes, setFabricNotes] = useState('');
  const [extraInstructions, setExtraInstructions] = useState('');
  const [productPhotoPath, setProductPhotoPath] = useState<string>('');
  const [productPhotoMode, setProductPhotoMode] = useState<ProductPhotoMode>('worn_by_model');
  const [useBaseModel, setUseBaseModel] = useState(true);
  const [customModelPhotoPath, setCustomModelPhotoPath] = useState('');
  const [durationOverride, setDurationOverride] = useState<Record<string, VideoDuration>>({});
  const [sceneModelOverride, setSceneModelOverride] = useState<Record<string, boolean>>({});

  // UI feedback
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Auto-select first format when formats arrive
  useEffect(() => {
    if (!selectedSlug && formats.length > 0) {
      setSelectedSlug(formats[0].slug);
    }
  }, [formats, selectedSlug]);

  // Load full blueprint whenever selection changes
  useEffect(() => {
    if (!selectedSlug) {
      setBlueprint(null);
      return;
    }
    let cancelled = false;
    setLoadingFormat(true);
    window.studioApi
      .getFormat(selectedSlug)
      .then((loaded) => {
        if (cancelled) return;
        setBlueprint(loaded);
        setDurationOverride({});
        setSceneModelOverride({});
        if (loaded) {
          // Smart default: disable base model for pure POV product formats
          setUseBaseModel(loaded.category !== 'pov_produto');
        }
      })
      .catch((err) => {
        if (!cancelled) {
          onNotify(
            'error',
            'Erro ao carregar formato',
            err instanceof Error ? err.message : String(err)
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingFormat(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedSlug, onNotify]);

  const parsedColors = useMemo(
    () =>
      colorsInput
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0),
    [colorsInput]
  );

  const cards = useMemo(() => {
    if (!blueprint) return [];
    return generatePromptPack({
      format: blueprint,
      productName,
      colors: parsedColors,
      fabricNotes,
      extraInstructions,
      productPhotoPath,
      productPhotoMode,
      useBaseModel,
      baseModel,
      customModelPhotoPath: customModelPhotoPath || undefined,
      durationOverride,
      sceneModelOverride,
    });
  }, [
    blueprint,
    productName,
    parsedColors,
    fabricNotes,
    extraInstructions,
    productPhotoPath,
    productPhotoMode,
    useBaseModel,
    baseModel,
    customModelPhotoPath,
    durationOverride,
    sceneModelOverride,
  ]);

  const modelAnglesCount = baseModel
    ? MODEL_ANGLES.filter((a) => Boolean(baseModel.angles?.[a])).length
    : 0;

  async function handleCopy(key: string, text: string, label: string) {
    try {
      await window.studioApi.copyToClipboard(text);
      setCopiedKey(key);
      onNotify('success', `${label} copiado!`);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch (err) {
      onNotify(
        'error',
        'Erro ao copiar',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async function handlePickProductPhoto() {
    const res = await window.studioApi.pickImages({
      multiple: false,
      title: 'Selecionar foto do produto',
    });
    if (!res.canceled && res.paths.length > 0) {
      setProductPhotoPath(res.paths[0]);
    }
  }

  async function handlePickCustomModelPhoto() {
    const res = await window.studioApi.pickImages({
      multiple: false,
      title: 'Selecionar foto customizada da modelo base',
    });
    if (!res.canceled && res.paths.length > 0) {
      setCustomModelPhotoPath(res.paths[0]);
    }
  }

  async function handleDownloadFrame(sceneId: string, order: number) {
    if (!blueprint) return;
    try {
      const res = await window.studioApi.saveFormatFrame(blueprint.slug, sceneId);
      if (res.saved) {
        onNotify('success', `Frame da cena #${order} salvo`, res.filePath);
      }
    } catch (err) {
      onNotify(
        'error',
        'Erro ao baixar frame',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async function handleDownloadAllFrames() {
    if (!blueprint) return;
    try {
      const res = await window.studioApi.exportAllFormatFrames(blueprint.slug);
      if (res.ok && res.data?.saved) {
        onNotify('success', `${res.data.count} frame(s) salvos`, res.data.folderPath);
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
  }

  if (formats.length === 0) {
    return (
      <div className="p-6 max-w-5xl mx-auto animate-studio-in">
        <EmptyState
          icon={Sparkles}
          title="Nenhum formato salvo ainda"
          description="Extraia um formato na aba Formatos para gerar pacotes completos de prompts (Nano Banana + Veo 3.1) com guia visual de anexos."
          action={
            <button
              type="button"
              onClick={onNavigateToFormats}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold"
            >
              <Wand2 className="w-4 h-4" />
              Ir para Formatos
            </button>
          }
        />
      </div>
    );
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-5 animate-studio-in pb-12">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-bold text-zinc-100 tracking-tight">
              Gerador de Prompts (Manual Flow)
            </h2>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/30">
              Fluxo 3 Referências
            </span>
          </div>
          <p className="text-xs text-zinc-400 mt-1">
            Escolha o formato base, a modelo e a foto do produto — gere todos os prompts{' '}
            <strong className="text-zinc-200">Nano Banana</strong> +{' '}
            <strong className="text-zinc-200">Veo 3.1</strong> com a ordem exata de anexos para
            jogar no Flow.
          </p>
        </div>

        {cards.length > 0 && blueprint && (
          <div className="flex flex-wrap items-center gap-2">
            {blueprint.scenes.some((s) => Boolean(s.sampleFrameAbsolutePath)) && (
              <button
                type="button"
                onClick={() => void handleDownloadAllFrames()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 text-zinc-200 text-xs font-medium transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-emerald-400" />
                Baixar frames
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                void handleCopy(
                  'batch-images',
                  formatPromptPackText(cards, 'images', {
                    formatName: blueprint.name,
                    productName,
                  }),
                  'Todos os prompts de imagem'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 text-zinc-200 text-xs font-medium transition-colors"
            >
              {copiedKey === 'batch-images' ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <ImageIcon className="w-3.5 h-3.5 text-sky-400" />
              )}
              Copiar Imagens
            </button>
            <button
              type="button"
              onClick={() =>
                void handleCopy(
                  'batch-videos',
                  formatPromptPackText(cards, 'videos', {
                    formatName: blueprint.name,
                    productName,
                  }),
                  'Todos os prompts de vídeo'
                )
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 text-zinc-200 text-xs font-medium transition-colors"
            >
              {copiedKey === 'batch-videos' ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Clapperboard className="w-3.5 h-3.5 text-amber-400" />
              )}
              Copiar Vídeos
            </button>
            <button
              type="button"
              onClick={() =>
                void handleCopy(
                  'batch-both',
                  formatPromptPackText(cards, 'both', {
                    formatName: blueprint.name,
                    productName,
                  }),
                  'Pacote completo (Img + Vídeo)'
                )
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold transition-colors shadow-sm shadow-rose-500/20"
            >
              {copiedKey === 'batch-both' ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              Copiar Pacote
            </button>
          </div>
        )}
      </div>

      {/* Config Panel */}
      <section className="studio-card rounded-2xl p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Format + Product + Instructions */}
        <div className="lg:col-span-7 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="space-y-1.5 sm:col-span-2">
              <span className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-rose-400" />
                Formato Base de Vídeo
              </span>
              <select
                value={selectedSlug}
                onChange={(e) => setSelectedSlug(e.target.value)}
                className="w-full px-3 py-2 rounded-xl text-xs studio-input"
              >
                {formats.map((f) => (
                  <option key={f.slug} value={f.slug}>
                    {f.name} ({FORMAT_CATEGORY_LABELS[f.category]} · {f.scenesCount} cenas)
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1.5">
              <span className="text-xs font-medium text-zinc-300">Produto que vai vender</span>
              <input
                type="text"
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                placeholder="Ex.: blusa cropped canelada"
                className="w-full px-3 py-2 rounded-xl text-xs studio-input"
              />
            </label>

            <label className="space-y-1.5">
              <span className="text-xs font-medium text-zinc-300">
                Cor(es) (separe por vírgula)
              </span>
              <input
                type="text"
                value={colorsInput}
                onChange={(e) => setColorsInput(e.target.value)}
                placeholder="Preto, Vinho, Off-white"
                className="w-full px-3 py-2 rounded-xl text-xs studio-input"
              />
            </label>
          </div>

          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-zinc-300">
              Tecido / acabamento / detalhes (opcional)
            </span>
            <input
              type="text"
              value={fabricNotes}
              onChange={(e) => setFabricNotes(e.target.value)}
              placeholder="Ex.: ribana grossa fosca, alça fina regulável, elástico na barra"
              className="w-full px-3 py-2 rounded-xl text-xs studio-input"
            />
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs font-medium text-zinc-300">
              Instruções específicas para o vídeo (opcional)
            </span>
            <textarea
              rows={2}
              value={extraInstructions}
              onChange={(e) => setExtraInstructions(e.target.value)}
              placeholder="Ex.: manter short jeans branco da modelo base, foco no caimento soltinho na barriga, sem mostrar rosto..."
              className="w-full px-3 py-2 rounded-xl text-xs studio-input resize-y"
            />
          </label>
        </div>

        {/* Right: Product Photo + Base Model */}
        <div className="lg:col-span-5 space-y-4">
          {/* Product photo */}
          <div className="rounded-xl bg-zinc-950/70 border border-zinc-800/80 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5 text-sky-400" />
                Foto do Produto
              </span>
              <button
                type="button"
                onClick={() => void handlePickProductPhoto()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] font-medium"
              >
                <Upload className="w-3 h-3" />
                {productPhotoPath ? 'Trocar foto' : 'Enviar foto'}
              </button>
            </div>

            <div className="flex items-center gap-3">
              <div className="w-14 h-18 rounded-lg overflow-hidden bg-zinc-900 border border-zinc-800 shrink-0 flex items-center justify-center">
                {productPhotoPath ? (
                  <MediaImage
                    absolutePath={productPhotoPath}
                    alt="Foto do produto"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <ImageIcon className="w-5 h-5 text-zinc-600" />
                )}
              </div>

              <div className="flex-1 min-w-0 space-y-1.5">
                <span className="text-[11px] text-zinc-400 block">O que aparece nessa foto?</span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setProductPhotoMode('product_only')}
                    className={`px-2 py-1.5 rounded-lg text-[10px] font-semibold border transition-colors ${
                      productPhotoMode === 'product_only'
                        ? 'bg-sky-500/20 border-sky-500/45 text-sky-200'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Só o produto
                  </button>
                  <button
                    type="button"
                    onClick={() => setProductPhotoMode('worn_by_model')}
                    className={`px-2 py-1.5 rounded-lg text-[10px] font-semibold border transition-colors ${
                      productPhotoMode === 'worn_by_model'
                        ? 'bg-amber-500/20 border-amber-500/45 text-amber-200'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Outra pessoa vestindo
                  </button>
                </div>
              </div>
            </div>

            {productPhotoMode === 'worn_by_model' && (
              <div className="flex items-start gap-2 rounded-lg bg-amber-500/10 border border-amber-500/25 px-2.5 py-1.5 text-[10px] text-amber-200/90 leading-snug">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
                <span>
                  Trava <strong>IDENTITY & HAIR LOCK</strong> ativada: o prompt manda ignorar cabelo,
                  rosto, corpo e fundo da pessoa da foto do produto.
                </span>
              </div>
            )}
          </div>

          {/* Base Model */}
          <div className="rounded-xl bg-zinc-950/70 border border-zinc-800/80 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useBaseModel}
                  onChange={(e) => {
                    setUseBaseModel(e.target.checked);
                    setSceneModelOverride({});
                  }}
                  className="rounded accent-rose-500"
                />
                <span className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                  <UserSquare2 className="w-3.5 h-3.5 text-emerald-400" />
                  Usar Modelo Base
                </span>
              </label>
              <span className="text-[10px] text-zinc-500 font-mono">
                {useBaseModel ? `3 refs (pose→modelo→peça)` : `2 refs POV (pose→produto)`}
              </span>
            </div>

            {useBaseModel && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-1.5">
                  {MODEL_ANGLES.map((angle) => {
                    const abs = customModelPhotoPath || baseModel?.angles?.[angle]?.absolutePath;
                    return (
                      <div
                        key={angle}
                        className="w-9 h-12 rounded-md overflow-hidden bg-zinc-900 border border-zinc-800"
                        title={`Ângulo ${angle}`}
                      >
                        <MediaImage
                          absolutePath={abs}
                          alt={angle}
                          fallbackLabel={angle[0].toUpperCase()}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    );
                  })}
                  <div className="pl-1 text-[10px] text-zinc-400">
                    {customModelPhotoPath
                      ? 'Foto customizada selecionada'
                      : `${modelAnglesCount}/3 ângulos de _BASE_MODELO`}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handlePickCustomModelPhoto()}
                    className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[10px] font-medium"
                  >
                    {customModelPhotoPath ? 'Trocar' : 'Outra foto'}
                  </button>
                  {customModelPhotoPath ? (
                    <button
                      type="button"
                      onClick={() => setCustomModelPhotoPath('')}
                      className="px-2 py-1 rounded-lg text-[10px] text-zinc-400 hover:text-zinc-200"
                    >
                      Padrão
                    </button>
                  ) : (
                    modelAnglesCount < 3 && (
                      <button
                        type="button"
                        onClick={onNavigateToModels}
                        className="px-2 py-1 rounded-lg text-[10px] text-rose-300 hover:text-rose-200"
                      >
                        Cadastrar
                      </button>
                    )
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Output Cards */}
      {loadingFormat ? (
        <div className="py-12 flex items-center justify-center gap-2 text-xs text-zinc-400">
          <Loader2 className="w-4 h-4 animate-spin text-rose-400" />
          Carregando cenas do formato...
        </div>
      ) : (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-zinc-100">
              Prompts prontos para o Google Flow{' '}
              <span className="text-zinc-500 font-normal">({cards.length} cena{cards.length === 1 ? '' : 's'})</span>
            </h3>
            <span className="text-[11px] text-zinc-400">
              Dica: gere cada imagem em <strong className="text-emerald-300">Nano Banana 2.1 · 9:16 · 1x</strong> e depois anime no{' '}
              <strong className="text-amber-300">Veo 3.1 - Lite [Lower Priority]</strong>.
            </span>
          </div>

          <div className="space-y-4">
            {cards.map((card) => {
              const imgKey = `img-${card.id}`;
              const vidKey = `vid-${card.id}`;
              return (
                <article
                  key={card.id}
                  className="studio-card rounded-2xl p-4 space-y-3.5"
                >
                  {/* Card Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-zinc-800/70">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="w-6 h-6 rounded-lg bg-rose-500/20 border border-rose-500/35 text-rose-200 text-xs font-bold flex items-center justify-center">
                        {card.order}
                      </span>
                      <h4 className="text-sm font-bold text-zinc-100">{card.title}</h4>
                      <span className="px-2 py-0.5 rounded-md bg-zinc-900 border border-zinc-800 text-[10px] font-semibold text-zinc-300">
                        {card.color}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] font-mono">
                        Corte sugerido: {card.targetCutDurationSec.toFixed(1)}s
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const hasModel = card.attachments.some((a) => a.role === 'base_model');
                          setSceneModelOverride((prev) => ({ ...prev, [card.id]: !hasModel }));
                        }}
                        title="Incluir ou remover foto da Modelo Base apenas nesta cena"
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-semibold transition-colors ${
                          card.attachments.some((a) => a.role === 'base_model')
                            ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/25'
                            : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <UserSquare2 className="w-3 h-3" />
                        {card.attachments.some((a) => a.role === 'base_model')
                          ? '3 refs (c/ modelo)'
                          : '2 refs (s/ modelo)'}
                      </button>
                      <div className="inline-flex items-center gap-1 rounded-lg bg-zinc-950 border border-zinc-800 p-0.5">
                        {([6, 8] as VideoDuration[]).map((dur) => (
                          <button
                            key={dur}
                            type="button"
                            onClick={() =>
                              setDurationOverride((prev) => ({ ...prev, [card.id]: dur }))
                            }
                            className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors ${
                              card.suggestedVeoDuration === dur
                                ? 'bg-rose-500 text-white'
                                : 'text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            Veo {dur}s
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Attachment Order Strip */}
                  <div className="space-y-1.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                      Anexar no Google Flow exatamente nesta ordem:
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {card.attachments.map((att, idx) => (
                        <div key={att.index} className="flex items-center gap-2">
                          <div className="flex items-center gap-2.5 rounded-xl bg-zinc-950/80 border border-zinc-800/90 p-2 pr-3">
                            <span className="w-5 h-5 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                              {att.index}
                            </span>
                            <div className="w-9 h-12 rounded-md overflow-hidden bg-zinc-900 border border-zinc-800 shrink-0">
                              <MediaImage
                                absolutePath={att.absolutePath}
                                alt={att.label}
                                fallbackLabel={`#${att.index}`}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="min-w-0">
                              <div className="text-[11px] font-semibold text-zinc-100 leading-tight">
                                {att.label}
                              </div>
                              <div className="text-[10px] text-zinc-500 leading-tight">
                                {att.hint}
                              </div>
                              <div className="flex items-center gap-2 mt-1">
                                {att.role === 'scene_frame' && att.absolutePath && att.sceneId && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleDownloadFrame(att.sceneId!, card.order)
                                    }
                                    className="inline-flex items-center gap-0.5 text-[10px] text-emerald-400 hover:text-emerald-300 font-medium"
                                  >
                                    <Download className="w-2.5 h-2.5" />
                                    Baixar
                                  </button>
                                )}
                                {att.absolutePath && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void window.studioApi.openPath(att.absolutePath!)
                                    }
                                    className="inline-flex items-center gap-0.5 text-[10px] text-sky-400 hover:text-sky-300 font-medium"
                                  >
                                    <FolderOpen className="w-2.5 h-2.5" />
                                    Abrir
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                          {idx < card.attachments.length - 1 && (
                            <ArrowRight className="w-3.5 h-3.5 text-zinc-600 shrink-0" />
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Two Prompts Side by Side */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {/* Image Prompt */}
                    <div className="rounded-xl bg-zinc-950/75 border border-zinc-800/80 p-3 flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-sky-300 flex items-center gap-1.5">
                          <ImageIcon className="w-3.5 h-3.5" />
                          1. Prompt de Imagem (Nano Banana)
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopy(
                              imgKey,
                              card.imagePrompt,
                              `Prompt de imagem #${card.order}`
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-200 text-[10px] font-semibold transition-colors"
                        >
                          {copiedKey === imgKey ? (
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
                      <pre className="text-[11px] font-mono text-zinc-300 whitespace-pre-wrap leading-relaxed max-h-40 overflow-y-auto">
                        {card.imagePrompt}
                      </pre>
                    </div>

                    {/* Video Prompt */}
                    <div className="rounded-xl bg-zinc-950/75 border border-zinc-800/80 p-3 flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-amber-300 flex items-center gap-1.5">
                          <Clapperboard className="w-3.5 h-3.5" />
                          2. Prompt de Vídeo (Veo 3.1 Low Priority)
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopy(
                              vidKey,
                              card.videoPrompt,
                              `Prompt de vídeo #${card.order}`
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-200 text-[10px] font-semibold transition-colors"
                        >
                          {copiedKey === vidKey ? (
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
                      <pre className="text-[11px] font-mono text-zinc-300 whitespace-pre-wrap leading-relaxed max-h-40 overflow-y-auto">
                        {card.videoPrompt}
                      </pre>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
