import { useEffect, useState, type DragEvent } from 'react';
import {
  CheckCircle2,
  Maximize2,
  RefreshCw,
  Save,
  Trash2,
  Upload,
  UserSquare2,
} from 'lucide-react';
import type { BaseModelMetadata, ModelAngle } from '@shared/types';
import { MODEL_ANGLES, MODEL_ANGLE_LABELS } from '@shared/types';
import { MediaImage } from '../components/MediaImage';
import { Modal } from '../components/Modal';
import { ModelAngleBadge } from '../components/StatusBadge';
import type { ToastType } from '../components/Toast';

interface ModelsPageProps {
  baseModel: BaseModelMetadata | null;
  onBaseModelUpdated: (updated: BaseModelMetadata) => void;
  onNotify: (type: ToastType, title: string, description?: string) => void;
}

const ANGLE_DESCRIPTIONS: Record<ModelAngle, string> = {
  frente: 'Usada nos takes de Frente, Unboxing e Detalhe de Cós/Bolso.',
  perfil: 'Usada no take de Perfil e transição para giro lateral.',
  costas: 'Usada no take de Costas para manter proporção e caimento.',
};

interface ElectronFile extends File {
  path?: string;
}

export function ModelsPage({ baseModel, onBaseModelUpdated, onNotify }: ModelsPageProps) {
  const [name, setName] = useState('');
  const [skinTone, setSkinTone] = useState('');
  const [bodyBuild, setBodyBuild] = useState('');
  const [defaultSetting, setDefaultSetting] = useState('');
  const [notes, setNotes] = useState('');
  const [savingMeta, setSavingMeta] = useState(false);
  const [uploadingAngle, setUploadingAngle] = useState<ModelAngle | null>(null);
  const [dragOverAngle, setDragOverAngle] = useState<ModelAngle | null>(null);
  const [confirmRemoveAngle, setConfirmRemoveAngle] = useState<ModelAngle | null>(null);
  const [zoomAngle, setZoomAngle] = useState<ModelAngle | null>(null);

  useEffect(() => {
    if (!baseModel) return;
    setName(baseModel.name ?? '');
    setSkinTone(baseModel.skinTone ?? '');
    setBodyBuild(baseModel.bodyBuild ?? '');
    setDefaultSetting(baseModel.defaultSetting ?? '');
    setNotes(baseModel.notes ?? '');
  }, [baseModel]);

  const completedCount = baseModel
    ? MODEL_ANGLES.filter((a) => Boolean(baseModel.angles?.[a])).length
    : 0;

  const isDirty = Boolean(
    baseModel &&
      (name !== (baseModel.name ?? '') ||
        skinTone !== (baseModel.skinTone ?? '') ||
        bodyBuild !== (baseModel.bodyBuild ?? '') ||
        defaultSetting !== (baseModel.defaultSetting ?? '') ||
        notes !== (baseModel.notes ?? ''))
  );

  async function handlePickAngleImage(angle: ModelAngle) {
    try {
      const result = await window.studioApi.pickImages({
        multiple: false,
        title: `Selecionar foto base — ${MODEL_ANGLE_LABELS[angle]}`,
      });
      if (result.canceled || result.paths.length === 0) return;

      setUploadingAngle(angle);
      const updated = await window.studioApi.saveBaseModelImage(angle, result.paths[0]);
      onBaseModelUpdated(updated);
      onNotify(
        'success',
        `Ângulo "${MODEL_ANGLE_LABELS[angle]}" salvo`,
        'Referência copiada para a pasta _BASE_MODELO.'
      );
    } catch (err) {
      onNotify(
        'error',
        'Erro ao salvar imagem da modelo',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setUploadingAngle(null);
    }
  }

  async function handleDrop(angle: ModelAngle, event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragOverAngle(null);
    const file = event.dataTransfer.files?.[0] as ElectronFile | undefined;
    if (file?.path) {
      try {
        setUploadingAngle(angle);
        const updated = await window.studioApi.saveBaseModelImage(angle, file.path);
        onBaseModelUpdated(updated);
        onNotify(
          'success',
          `Ângulo "${MODEL_ANGLE_LABELS[angle]}" salvo`,
          file.name
        );
      } catch (err) {
        onNotify(
          'error',
          'Erro ao salvar imagem arrastada',
          err instanceof Error ? err.message : String(err)
        );
      } finally {
        setUploadingAngle(null);
      }
      return;
    }
    await handlePickAngleImage(angle);
  }

  async function handleRemoveAngle(angle: ModelAngle) {
    try {
      const updated = await window.studioApi.removeBaseModelImage(angle);
      onBaseModelUpdated(updated);
      setConfirmRemoveAngle(null);
      onNotify('info', `Imagem "${MODEL_ANGLE_LABELS[angle]}" removida`);
    } catch (err) {
      onNotify(
        'error',
        'Erro ao remover imagem',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async function handleSaveMetadata() {
    setSavingMeta(true);
    try {
      const updated = await window.studioApi.updateBaseModelMetadata({
        name: name.trim(),
        skinTone: skinTone.trim(),
        bodyBuild: bodyBuild.trim(),
        defaultSetting: defaultSetting.trim(),
        notes: notes.trim(),
      });
      onBaseModelUpdated(updated);
      onNotify('success', 'Metadados da modelo salvos');
    } catch (err) {
      onNotify(
        'error',
        'Erro ao salvar metadados',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setSavingMeta(false);
    }
  }

  const zoomedAsset = zoomAngle ? baseModel?.angles?.[zoomAngle] : undefined;

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6 animate-studio-in">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-lg font-bold text-zinc-100 tracking-tight">
              Modelo Base <span className="text-zinc-500 font-mono text-sm">(_BASE_MODELO)</span>
            </h2>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                completedCount === 3
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                  : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {completedCount}/3 ângulos cadastrados
            </span>
          </div>
          <p className="text-xs text-zinc-400 mt-1">
            Cadastre fotos faceless (do queixo/pescoço para baixo) nos 3 ângulos para garantir
            consistência corporal e iluminação em todos os produtos.
          </p>
        </div>

        {/* Completion progress bar */}
        <div className="w-48 bg-zinc-900/80 border border-zinc-800 rounded-xl px-3 py-2">
          <div className="flex items-center justify-between text-[11px] mb-1.5">
            <span className="text-zinc-400">Prontidão</span>
            <span className="font-semibold text-zinc-200">
              {Math.round((completedCount / 3) * 100)}%
            </span>
          </div>
          <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                completedCount === 3 ? 'bg-emerald-500' : 'bg-rose-500'
              }`}
              style={{ width: `${(completedCount / 3) * 100}%` }}
            />
          </div>
        </div>
      </div>

      {/* 3 Angle Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {MODEL_ANGLES.map((angle) => {
          const asset = baseModel?.angles?.[angle];
          const isUploading = uploadingAngle === angle;
          const isDragOver = dragOverAngle === angle;

          return (
            <div
              key={angle}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverAngle(angle);
              }}
              onDragLeave={() => setDragOverAngle((prev) => (prev === angle ? null : prev))}
              onDrop={(e) => void handleDrop(angle, e)}
              className={`studio-card rounded-2xl overflow-hidden flex flex-col transition-all ${
                isDragOver ? 'border-rose-500 ring-2 ring-rose-500/25' : ''
              }`}
            >
              <div className="px-4 py-3 border-b border-zinc-800/80 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ModelAngleBadge angle={angle} size="sm" />
                  {asset && (
                    <span className="text-[11px] text-emerald-400 font-medium">Pronto</span>
                  )}
                </div>
                {asset && (
                  <span className="text-[10px] font-mono text-zinc-500 truncate max-w-[120px]">
                    {asset.filename}
                  </span>
                )}
              </div>

              {/* Image slot 9:16-friendly preview */}
              <div className="relative aspect-[3/4] bg-zinc-950/80 group">
                {asset ? (
                  <>
                    <MediaImage
                      key={`${asset.absolutePath}-${asset.updatedAt}`}
                      absolutePath={asset.absolutePath}
                      alt={`Modelo base — ${MODEL_ANGLE_LABELS[angle]}`}
                      className="w-full h-full object-cover cursor-zoom-in"
                      onClick={() => setZoomAngle(angle)}
                    />
                    <button
                      type="button"
                      onClick={() => setZoomAngle(angle)}
                      className="absolute top-2.5 right-2.5 p-2 rounded-xl bg-zinc-950/80 border border-zinc-700/80 text-zinc-200 opacity-0 group-hover:opacity-100 transition-opacity hover:bg-zinc-900"
                      title="Ampliar imagem"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => void handlePickAngleImage(angle)}
                    className="w-full h-full flex flex-col items-center justify-center gap-2.5 p-6 text-center hover:bg-zinc-900/50 transition-colors"
                  >
                    <div className="w-11 h-11 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-rose-400">
                      <Upload className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-zinc-200">
                        {isUploading ? 'Salvando...' : 'Clique ou arraste uma foto'}
                      </p>
                      <p className="text-[11px] text-zinc-500 mt-1">PNG, JPG ou WebP · Vertical 9:16</p>
                    </div>
                  </button>
                )}
              </div>

              <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                <p className="text-[11px] text-zinc-400 leading-relaxed">
                  {ANGLE_DESCRIPTIONS[angle]}
                </p>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => void handlePickAngleImage(angle)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-zinc-800 hover:bg-zinc-700 text-zinc-100 transition-colors disabled:opacity-50"
                  >
                    {asset ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5" />
                        Substituir
                      </>
                    ) : (
                      <>
                        <Upload className="w-3.5 h-3.5" />
                        Enviar Foto
                      </>
                    )}
                  </button>

                  {asset && (
                    <button
                      type="button"
                      onClick={() => setConfirmRemoveAngle(angle)}
                      className="p-2 rounded-xl bg-zinc-900 hover:bg-rose-500/15 border border-zinc-800 hover:border-rose-500/35 text-zinc-400 hover:text-rose-300 transition-colors"
                      title="Remover imagem"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Metadata Form */}
      <div className="studio-card rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-4 border-b border-zinc-800/80 pb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400">
              <UserSquare2 className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">Perfil da Modelo & Cenário Padrão</h3>
              <p className="text-[11px] text-zinc-400">
                Informações usadas como referência na criação de novos produtos e prompts.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={savingMeta || !isDirty}
            onClick={() => void handleSaveMetadata()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-white text-xs font-semibold transition-colors"
          >
            <Save className="w-3.5 h-3.5" />
            {savingMeta ? 'Salvando...' : 'Salvar Metadados'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="space-y-1.5">
            <span className="text-xs font-medium text-zinc-300">Nome / Identificação</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Modelo Principal BR — Provador Clean"
              className="w-full px-3 py-2 rounded-xl text-xs studio-input"
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-xs font-medium text-zinc-300">Tom de pele</span>
            <input
              type="text"
              value={skinTone}
              onChange={(e) => setSkinTone(e.target.value)}
              placeholder="Ex: Morena clara / pele bronzeada natural"
              className="w-full px-3 py-2 rounded-xl text-xs studio-input"
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-xs font-medium text-zinc-300">Biotipo / Manequim</span>
            <input
              type="text"
              value={bodyBuild}
              onChange={(e) => setBodyBuild(e.target.value)}
              placeholder="Ex: Manequim 38/40, altura média, cintura marcada"
              className="w-full px-3 py-2 rounded-xl text-xs studio-input"
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-xs font-medium text-zinc-300">Cenário padrão</span>
            <input
              type="text"
              value={defaultSetting}
              onChange={(e) => setDefaultSetting(e.target.value)}
              placeholder="Ex: Quarto minimalista bem iluminado com luz natural e parede neutra"
              className="w-full px-3 py-2 rounded-xl text-xs studio-input"
            />
          </label>

          <label className="space-y-1.5 md:col-span-2">
            <span className="text-xs font-medium text-zinc-300">Observações adicionais</span>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex: Unhas neutras curtas, sem acessórios chamativos, iluminação suave lateral..."
              className="w-full px-3 py-2 rounded-xl text-xs studio-input resize-none"
            />
          </label>
        </div>
      </div>

      {/* Lightbox Zoom Modal */}
      <Modal
        open={Boolean(zoomAngle && zoomedAsset)}
        onClose={() => setZoomAngle(null)}
        title={zoomAngle ? `Modelo Base — ${MODEL_ANGLE_LABELS[zoomAngle]}` : ''}
        subtitle={zoomedAsset?.filename}
        size="lg"
      >
        {zoomedAsset && (
          <div className="flex justify-center bg-zinc-950 rounded-xl overflow-hidden border border-zinc-800 max-h-[72vh]">
            <MediaImage
              absolutePath={zoomedAsset.absolutePath}
              alt={zoomedAsset.filename}
              className="max-h-[72vh] w-auto object-contain"
            />
          </div>
        )}
      </Modal>

      {/* Confirm Remove Modal */}
      <Modal
        open={Boolean(confirmRemoveAngle)}
        onClose={() => setConfirmRemoveAngle(null)}
        title="Remover foto da modelo base?"
        subtitle={
          confirmRemoveAngle
            ? `Ângulo: ${MODEL_ANGLE_LABELS[confirmRemoveAngle]}`
            : undefined
        }
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setConfirmRemoveAngle(null)}
              className="px-3.5 py-2 rounded-xl text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => confirmRemoveAngle && void handleRemoveAngle(confirmRemoveAngle)}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-rose-500 hover:bg-rose-400 text-white transition-colors"
            >
              Remover imagem
            </button>
          </>
        }
      >
        <p className="text-xs text-zinc-300 leading-relaxed">
          O arquivo será removido da pasta <span className="font-mono text-zinc-100">_BASE_MODELO</span>.
          Produtos já criados não serão apagados, mas novas gerações nesse ângulo exigirão uma nova foto.
        </p>
      </Modal>
    </div>
  );
}
