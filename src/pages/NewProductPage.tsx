import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Eye,
  ImagePlus,
  Layers,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  BaseModelMetadata,
  ProductProject,
  TakeType,
} from '@shared/types';
import {
  TAKE_LABELS,
  TAKE_TO_MODEL_ANGLE,
  TAKE_TYPES,
} from '@shared/types';
import { MediaImage } from '../components/MediaImage';
import { Modal } from '../components/Modal';
import { ModelAngleBadge } from '../components/StatusBadge';
import type { ToastType } from '../components/Toast';

interface NewProductPageProps {
  baseModel: BaseModelMetadata | null;
  settings: AppSettings | null;
  onProductCreated: (project: ProductProject) => void;
  onNavigateToModels: () => void;
  onNotify: (type: ToastType, title: string, description?: string) => void;
}

interface PendingPhoto {
  id: string;
  sourcePath: string;
  filename: string;
  color: string;
}

const CATEGORY_SUGGESTIONS = [
  'Calça legging',
  'Vestido midi',
  'Conjunto fitness',
  'Blusa cropped',
  'Short saia',
  'Macacão',
  'Calça wide leg',
  'Jaqueta',
];

const COLOR_SUGGESTIONS = [
  'Preto',
  'Vinho',
  'Marrom',
  'Bege',
  'Off-White',
  'Azul Marinho',
  'Verde Militar',
  'Rosa Antigo',
];

const TAKE_HINTS: Record<TakeType, string> = {
  unboxing: 'Mãos abrindo embalagem zip-lock mostrando a peça dobrada.',
  frente: 'Plano frontal faceless completo destacando modelagem e caimento.',
  perfil: 'Ângulo lateral para mostrar recorte, cintura e caimento.',
  costas: 'Vista traseira evidenciando ajuste, costuras e acabamento.',
  detalhe_cos_bolso: 'Close no cós, bolso, zíper ou textura do tecido.',
};

function basename(filePath: string): string {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

export function NewProductPage({
  baseModel,
  settings,
  onProductCreated,
  onNavigateToModels,
  onNotify,
}: NewProductPageProps) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [fabricNotes, setFabricNotes] = useState('');
  const [settingDescription, setSettingDescription] = useState('');
  const [extraInstructions, setExtraInstructions] = useState('');
  const [colors, setColors] = useState<string[]>(['Preto']);
  const [colorInput, setColorInput] = useState('');
  const [selectedTakes, setSelectedTakes] = useState<TakeType[]>([
    'unboxing',
    'frente',
    'perfil',
    'costas',
  ]);
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Prompt preview modal state
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewColor, setPreviewColor] = useState('');
  const [previewTake, setPreviewTake] = useState<TakeType>('frente');
  const [previewPrompt, setPreviewPrompt] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [copiedPreview, setCopiedPreview] = useState(false);

  useEffect(() => {
    if (baseModel?.defaultSetting && !settingDescription) {
      setSettingDescription(baseModel.defaultSetting);
    }
  }, [baseModel?.defaultSetting]);

  const totalJobs = colors.length * selectedTakes.length;

  const missingModelAngles = useMemo(() => {
    const required = new Set(selectedTakes.map((t) => TAKE_TO_MODEL_ANGLE[t]));
    return Array.from(required).filter((angle) => !baseModel?.angles?.[angle]);
  }, [selectedTakes, baseModel]);

  function addColorsFromRaw(raw: string) {
    const tokens = raw
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (tokens.length === 0) return;

    setColors((prev) => {
      const existingLower = new Set(prev.map((c) => c.toLowerCase()));
      const next = [...prev];
      for (const token of tokens) {
        if (!existingLower.has(token.toLowerCase())) {
          existingLower.add(token.toLowerCase());
          next.push(token);
        }
      }
      return next;
    });
    setColorInput('');
  }

  function handleColorKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addColorsFromRaw(colorInput);
    }
  }

  function removeColor(target: string) {
    setColors((prev) => prev.filter((c) => c !== target));
    setPhotos((prev) =>
      prev.map((p) => (p.color === target ? { ...p, color: '' } : p))
    );
  }

  function toggleTake(take: TakeType) {
    setSelectedTakes((prev) =>
      prev.includes(take) ? prev.filter((t) => t !== take) : [...prev, take]
    );
  }

  async function handleAddPhotos() {
    try {
      const result = await window.studioApi.pickImages({
        multiple: true,
        title: 'Selecionar fotos reais do produto',
      });
      if (result.canceled || result.paths.length === 0) return;

      setPhotos((prev) => {
        const existingPaths = new Set(prev.map((p) => p.sourcePath));
        const additions: PendingPhoto[] = [];
        for (const p of result.paths) {
          if (existingPaths.has(p)) continue;
          const filename = basename(p);
          const lower = filename.toLowerCase();
          const matchedColor = colors.find((c) => lower.includes(c.toLowerCase())) ?? '';
          additions.push({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            sourcePath: p,
            filename,
            color: matchedColor,
          });
        }
        return [...prev, ...additions];
      });
    } catch (err) {
      onNotify(
        'error',
        'Erro ao selecionar fotos',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  function removePhoto(id: string) {
    setPhotos((prev) => prev.filter((p) => p.id !== id));
  }

  function updatePhotoColor(id: string, color: string) {
    setPhotos((prev) => prev.map((p) => (p.id === id ? { ...p, color } : p)));
  }

  async function loadPromptPreview(targetColor: string, targetTake: TakeType) {
    setPreviewLoading(true);
    try {
      const text = await window.studioApi.previewImagePrompt({
        category: category.trim() || 'peça de moda',
        color: targetColor || colors[0] || 'Preto',
        take: targetTake,
        fabricNotes: fabricNotes.trim(),
        extraInstructions: extraInstructions.trim(),
        settingDescription: settingDescription.trim() || undefined,
      });
      setPreviewPrompt(text);
    } catch (err) {
      setPreviewPrompt(
        `Erro ao gerar prévia: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setPreviewLoading(false);
    }
  }

  function openPromptPreview() {
    const firstColor = colors[0] || 'Preto';
    const firstTake = selectedTakes[0] || 'frente';
    setPreviewColor(firstColor);
    setPreviewTake(firstTake);
    setPreviewOpen(true);
    void loadPromptPreview(firstColor, firstTake);
  }

  async function handleCopyPreview() {
    if (!previewPrompt) return;
    await window.studioApi.copyToClipboard(previewPrompt);
    setCopiedPreview(true);
    setTimeout(() => setCopiedPreview(false), 1800);
  }

  async function handleCreateProduct() {
    if (!name.trim()) {
      onNotify('warning', 'Informe o nome do produto');
      return;
    }
    if (!category.trim()) {
      onNotify('warning', 'Informe a categoria do produto');
      return;
    }
    if (colors.length === 0) {
      onNotify('warning', 'Adicione pelo menos 1 cor');
      return;
    }
    if (selectedTakes.length === 0) {
      onNotify('warning', 'Selecione pelo menos 1 take');
      return;
    }
    if (photos.length === 0) {
      onNotify('warning', 'Adicione pelo menos 1 foto real do produto');
      return;
    }

    setSubmitting(true);
    try {
      const result = await window.studioApi.createProduct({
        name: name.trim(),
        category: category.trim(),
        fabricNotes: fabricNotes.trim(),
        extraInstructions: extraInstructions.trim(),
        settingDescription: settingDescription.trim() || undefined,
        colors,
        takes: selectedTakes,
        photoSourcePaths: photos.map((p) => ({
          sourcePath: p.sourcePath,
          color: p.color || undefined,
        })),
        maxRetries: settings?.maxRetries,
      });

      if (!result.ok || !result.data) {
        onNotify('error', 'Não foi possível criar o produto', result.error ?? 'Erro desconhecido');
        return;
      }

      onNotify(
        'success',
        `Produto "${result.data.name}" criado`,
        `Fila montada com ${result.data.jobs.length} job(s).`
      );
      onProductCreated(result.data);
    } catch (err) {
      onNotify(
        'error',
        'Erro ao criar produto',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setSubmitting(false);
    }
  }

  const canSubmit =
    Boolean(name.trim()) &&
    Boolean(category.trim()) &&
    colors.length > 0 &&
    selectedTakes.length > 0 &&
    photos.length > 0 &&
    !submitting;

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-5 animate-studio-in pb-10">
      {/* Header + Live Summary Badge */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-zinc-100 tracking-tight">Novo Produto</h2>
          <p className="text-xs text-zinc-400 mt-1">
            Configure cores, takes e fotos reais para montar automaticamente a fila de geração.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-rose-500/12 border border-rose-500/30 text-xs">
            <Layers className="w-4 h-4 text-rose-400" />
            <span className="text-zinc-300">
              <strong className="text-zinc-100">{colors.length}</strong>{' '}
              {colors.length === 1 ? 'cor' : 'cores'} ×{' '}
              <strong className="text-zinc-100">{selectedTakes.length}</strong>{' '}
              {selectedTakes.length === 1 ? 'take' : 'takes'} ={' '}
              <strong className="text-rose-300">{totalJobs} jobs</strong>
            </span>
          </div>

          <button
            type="button"
            onClick={openPromptPreview}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 text-zinc-200 text-xs font-medium transition-colors"
          >
            <Eye className="w-3.5 h-3.5 text-sky-400" />
            Pré-visualizar Prompt
          </button>
        </div>
      </div>

      {/* Warning if required base model angles are missing */}
      {missingModelAngles.length > 0 && (
        <div className="flex items-center justify-between gap-4 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/30">
          <div className="flex items-center gap-2.5 text-xs text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              Alguns ângulos da Modelo Base necessários para os takes selecionados ainda não estão
              cadastrados ({missingModelAngles.join(', ')}).
            </span>
          </div>
          <button
            type="button"
            onClick={onNavigateToModels}
            className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 text-xs font-semibold shrink-0 transition-colors"
          >
            Ir para Modelo Base
          </button>
        </div>
      )}

      {/* Main 2-column layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left column: Details & Colors */}
        <div className="lg:col-span-7 space-y-5">
          {/* Basic Info */}
          <section className="studio-card rounded-2xl p-5 space-y-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              1. Dados do Produto
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <label className="space-y-1.5 sm:col-span-2">
                <span className="text-xs font-medium text-zinc-200">
                  Nome do Produto <span className="text-rose-400">*</span>
                </span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Calça Legging Montaria Cós Alto com Bolso"
                  className="w-full px-3 py-2 rounded-xl text-xs studio-input"
                />
              </label>

              <div className="space-y-1.5 sm:col-span-2">
                <label className="text-xs font-medium text-zinc-200 block">
                  Categoria <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="Ex: calça legging, vestido midi, conjunto fitness..."
                  className="w-full px-3 py-2 rounded-xl text-xs studio-input"
                />
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {CATEGORY_SUGGESTIONS.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(cat)}
                      className={`px-2 py-0.5 rounded-md text-[11px] border transition-colors ${
                        category.toLowerCase() === cat.toLowerCase()
                          ? 'bg-rose-500/20 text-rose-200 border-rose-500/40'
                          : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200 hover:border-zinc-700'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <label className="space-y-1.5 sm:col-span-2">
                <span className="text-xs font-medium text-zinc-200">Tecido & Caimento</span>
                <textarea
                  rows={2}
                  value={fabricNotes}
                  onChange={(e) => setFabricNotes(e.target.value)}
                  placeholder="Ex: Poliamida encorpada fosca de alta compressão, toque macio, zero transparência..."
                  className="w-full px-3 py-2 rounded-xl text-xs studio-input resize-none"
                />
              </label>

              <label className="space-y-1.5 sm:col-span-2">
                <span className="text-xs font-medium text-zinc-200">Descrição do Cenário</span>
                <input
                  type="text"
                  value={settingDescription}
                  onChange={(e) => setSettingDescription(e.target.value)}
                  placeholder={
                    baseModel?.defaultSetting ||
                    'Ex: Quarto minimalista bem iluminado com luz natural suave'
                  }
                  className="w-full px-3 py-2 rounded-xl text-xs studio-input"
                />
              </label>

              <label className="space-y-1.5 sm:col-span-2">
                <span className="text-xs font-medium text-zinc-200">Instruções Extras</span>
                <textarea
                  rows={2}
                  value={extraInstructions}
                  onChange={(e) => setExtraInstructions(e.target.value)}
                  placeholder="Ex: Preservar bolso lateral funcional, zíper dourado discreto e barra reta..."
                  className="w-full px-3 py-2 rounded-xl text-xs studio-input resize-none"
                />
              </label>
            </div>
          </section>

          {/* Colors */}
          <section className="studio-card rounded-2xl p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                2. Variações de Cor <span className="text-rose-400">*</span>
              </h3>
              <span className="text-[11px] text-zinc-500">
                Aceita colar lista separada por vírgula
              </span>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={colorInput}
                onChange={(e) => setColorInput(e.target.value)}
                onKeyDown={handleColorKeyDown}
                onPaste={(e) => {
                  const pasted = e.clipboardData.getData('text');
                  if (pasted.includes(',') || pasted.includes('\n')) {
                    e.preventDefault();
                    addColorsFromRaw(pasted);
                  }
                }}
                placeholder="Digite uma cor ou cole várias (ex: Preto, Vinho, Marrom)..."
                className="flex-1 px-3 py-2 rounded-xl text-xs studio-input"
              />
              <button
                type="button"
                onClick={() => addColorsFromRaw(colorInput)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-medium transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Adicionar
              </button>
            </div>

            {/* Active color chips */}
            <div className="flex flex-wrap gap-2 min-h-[32px]">
              {colors.length === 0 ? (
                <span className="text-xs text-zinc-500 italic">
                  Nenhuma cor adicionada ainda.
                </span>
              ) : (
                colors.map((color) => (
                  <span
                    key={color}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-100 text-xs font-medium"
                  >
                    {color}
                    <button
                      type="button"
                      onClick={() => removeColor(color)}
                      className="text-rose-300/70 hover:text-rose-100 transition-colors"
                      aria-label={`Remover cor ${color}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))
              )}
            </div>

            {/* Quick color suggestions */}
            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-zinc-800/70">
              <span className="text-[11px] text-zinc-500 mr-1">Rápido:</span>
              {COLOR_SUGGESTIONS.filter(
                (c) => !colors.some((ex) => ex.toLowerCase() === c.toLowerCase())
              ).map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => addColorsFromRaw(color)}
                  className="px-2 py-0.5 rounded-md bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[11px] text-zinc-400 hover:text-zinc-200 transition-colors"
                >
                  + {color}
                </button>
              ))}
            </div>
          </section>
        </div>

        {/* Right column: Takes & Real Photos */}
        <div className="lg:col-span-5 space-y-5">
          {/* Takes */}
          <section className="studio-card rounded-2xl p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                3. Takes por Cor <span className="text-rose-400">*</span>
              </h3>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSelectedTakes([...TAKE_TYPES])}
                  className="text-rose-400 hover:text-rose-300 font-medium"
                >
                  Todos
                </button>
                <span className="text-zinc-700">·</span>
                <button
                  type="button"
                  onClick={() => setSelectedTakes(['frente', 'perfil', 'costas'])}
                  className="text-zinc-400 hover:text-zinc-200"
                >
                  Essenciais
                </button>
              </div>
            </div>

            <div className="space-y-2">
              {TAKE_TYPES.map((take) => {
                const checked = selectedTakes.includes(take);
                const angle = TAKE_TO_MODEL_ANGLE[take];
                const hasModelAngle = Boolean(baseModel?.angles?.[angle]);

                return (
                  <label
                    key={take}
                    className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all ${
                      checked
                        ? 'bg-rose-500/10 border-rose-500/35'
                        : 'bg-zinc-950/50 border-zinc-800/80 hover:border-zinc-700'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleTake(take)}
                      className="mt-0.5 accent-rose-500 rounded"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-zinc-100">
                          {TAKE_LABELS[take]}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <ModelAngleBadge angle={angle} size="xs" />
                          {!hasModelAngle && (
                            <span
                              title="Ângulo da modelo base ausente"
                              className="w-2 h-2 rounded-full bg-amber-400"
                            />
                          )}
                        </div>
                      </div>
                      <p className="text-[11px] text-zinc-400 mt-0.5 leading-snug">
                        {TAKE_HINTS[take]}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          </section>

          {/* Real Photos */}
          <section className="studio-card rounded-2xl p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  4. Fotos Reais do Produto <span className="text-rose-400">*</span>
                </h3>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  Associe cada foto a uma cor (opcional) para referência exata no Flow e QA.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleAddPhotos()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-medium shrink-0 transition-colors"
              >
                <ImagePlus className="w-3.5 h-3.5 text-rose-400" />
                Adicionar Fotos
              </button>
            </div>

            {photos.length === 0 ? (
              <button
                type="button"
                onClick={() => void handleAddPhotos()}
                className="w-full py-8 px-4 rounded-xl border border-dashed border-zinc-800 hover:border-rose-500/40 bg-zinc-950/50 hover:bg-zinc-900/50 flex flex-col items-center justify-center gap-2 transition-colors"
              >
                <ImagePlus className="w-6 h-6 text-zinc-500" />
                <span className="text-xs font-medium text-zinc-300">
                  Clique para selecionar fotos reais
                </span>
                <span className="text-[11px] text-zinc-500">
                  Múltiplas imagens permitidas (PNG, JPG, WebP)
                </span>
              </button>
            ) : (
              <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                {photos.map((photo) => (
                  <div
                    key={photo.id}
                    className="flex items-center gap-3 p-2 rounded-xl bg-zinc-950/70 border border-zinc-800/80"
                  >
                    <div className="w-12 h-14 rounded-lg overflow-hidden bg-zinc-900 border border-zinc-800 shrink-0">
                      <MediaImage
                        absolutePath={photo.sourcePath}
                        alt={photo.filename}
                        fallbackLabel=""
                      />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="text-xs font-medium text-zinc-200 truncate">
                        {photo.filename}
                      </p>
                      <select
                        value={photo.color}
                        onChange={(e) => updatePhotoColor(photo.id, e.target.value)}
                        className="w-full px-2 py-1 rounded-lg text-[11px] studio-input"
                      >
                        <option value="">Geral (todas as cores)</option>
                        {colors.map((c) => (
                          <option key={c} value={c}>
                            Cor: {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() => removePhoto(photo.id)}
                      className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors shrink-0"
                      title="Remover foto"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Footer Submit Bar */}
      <div className="studio-card rounded-2xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="text-xs text-zinc-400">
          Serão criadas as pastas do projeto e <strong className="text-zinc-100">{totalJobs}</strong>{' '}
          jobs prontos na fila com prompts individuais.
        </div>

        <button
          type="button"
          disabled={!canSubmit}
          onClick={() => void handleCreateProduct()}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-500 hover:bg-rose-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-white text-xs font-semibold shadow-lg shadow-rose-500/20 disabled:shadow-none transition-all"
        >
          <Sparkles className="w-4 h-4" />
          {submitting ? 'Criando produto...' : 'Criar Produto & Montar Fila'}
        </button>
      </div>

      {/* Live Prompt Preview Modal */}
      <Modal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title="Pré-visualização do Prompt de Imagem"
        subtitle="Prompt em inglês gerado automaticamente para o Nano Banana 2 no Google Flow."
        size="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => void handleCopyPreview()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-medium transition-colors"
            >
              {copiedPreview ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  Copiado
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copiar prompt
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setPreviewOpen(false)}
              className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold transition-colors"
            >
              Fechar
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-zinc-400">Cor de exemplo</span>
              <select
                value={previewColor}
                onChange={(e) => {
                  const val = e.target.value;
                  setPreviewColor(val);
                  void loadPromptPreview(val, previewTake);
                }}
                className="w-full px-3 py-2 rounded-xl text-xs studio-input"
              >
                {(colors.length > 0 ? colors : ['Preto']).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[11px] font-medium text-zinc-400">Take</span>
              <select
                value={previewTake}
                onChange={(e) => {
                  const val = e.target.value as TakeType;
                  setPreviewTake(val);
                  void loadPromptPreview(previewColor, val);
                }}
                className="w-full px-3 py-2 rounded-xl text-xs studio-input"
              >
                {TAKE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {TAKE_LABELS[t]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="rounded-xl bg-zinc-950 border border-zinc-800 p-4">
            {previewLoading ? (
              <p className="text-xs text-zinc-400 animate-pulse">Gerando prévia do prompt...</p>
            ) : (
              <pre className="text-xs text-zinc-200 whitespace-pre-wrap font-mono leading-relaxed">
                {previewPrompt}
              </pre>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}
