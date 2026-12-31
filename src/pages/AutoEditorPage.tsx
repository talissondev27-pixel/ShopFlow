import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Download,
  ExternalLink,
  Film,
  Loader2,
  Mic,
  MousePointerClick,
  Music,
  Plus,
  Scissors,
  Subtitles,
  Trash2,
  Type,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AutoEditorProgress,
  AutoEditorRenderResult,
  EditorArrowConfig,
  EditorCaptionsConfig,
  EditorClipItem,
  EditorTextOverlay,
  ProductProject,
} from '@shared/types';
import {
  getArrowTargetCoords,
  renderArrowOverlayPng,
  renderTextOverlayPng,
} from '../utils/canvasOverlays';
import type { ToastType } from '../components/Toast';

interface AutoEditorPageProps {
  activeProject: ProductProject | null;
  editorProgress: AutoEditorProgress | null;
  onNotify: (type: ToastType, title: string, description?: string) => void;
}

interface MediaToolsStatus {
  ffmpeg: boolean;
  ffprobe: boolean;
  ffmpegPath: string;
  ffprobePath: string;
}

const EDITOR_STAGES: Array<{
  key: AutoEditorProgress['stage'];
  label: string;
}> = [
  { key: 'preparing', label: 'Preparando' },
  { key: 'cutting_silences', label: 'Cortando silêncios' },
  { key: 'encoding_clips', label: 'Codificando clipes' },
  { key: 'assembling', label: 'Montando final' },
  { key: 'done', label: 'Pronto' },
];

function basename(filePath: string): string {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

function formatSec(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0.0s';
  return `${sec.toFixed(1)}s`;
}

function formatFileSizeMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0.0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AutoEditorPage({
  activeProject,
  editorProgress,
  onNotify,
}: AutoEditorPageProps) {
  const [toolsStatus, setToolsStatus] = useState<MediaToolsStatus | null>(null);
  const [checkingTools, setCheckingTools] = useState(true);

  // Clips
  const [clips, setClips] = useState<EditorClipItem[]>([]);
  const [addingClips, setAddingClips] = useState(false);

  // Silence Removal
  const [removeSilences, setRemoveSilences] = useState(true);
  const [silenceNoiseDb, setSilenceNoiseDb] = useState(-35);
  const [silenceMinSec, setSilenceMinSec] = useState(0.45);

  // Audio Tracks
  const [keepClipAudio, setKeepClipAudio] = useState(true);
  const [clipAudioVolume, setClipAudioVolume] = useState(1.0);
  const [voiceoverPath, setVoiceoverPath] = useState<string>('');
  const [voiceoverVolume, setVoiceoverVolume] = useState(1.0);
  const [musicPath, setMusicPath] = useState<string>('');
  const [musicVolume, setMusicVolume] = useState(0.2);

  // Text Overlay (Hook)
  const [textOverlay, setTextOverlay] = useState<EditorTextOverlay>({
    enabled: false,
    text: 'Olha esse caimento no corpo 🔥',
    position: 'top',
    fontSize: 56,
    textColor: '#ffffff',
    bgColor: '#09090b',
    bgOpacity: 0.72,
    startSec: 0,
    endSec: 3,
  });

  // Captions (ASS)
  const [captions, setCaptions] = useState<EditorCaptionsConfig>({
    enabled: false,
    scriptText: activeProject?.scriptText ?? '',
    fontSize: 52,
    textColor: '#ffffff',
    outlineColor: '#000000',
    highlightColor: '#f43f5e',
    position: 'bottom',
    wordsPerChunk: 3,
  });

  // CTA Arrow
  const initialCartLeft = getArrowTargetCoords('cart_left');
  const [ctaArrow, setCtaArrow] = useState<EditorArrowConfig>({
    enabled: false,
    target: 'cart_left',
    color: '#f43f5e',
    size: 130,
    x: initialCartLeft.x,
    y: initialCartLeft.y,
    angle: initialCartLeft.angle,
    label: 'AQUI',
    startSec: 0,
    blink: true,
  });
  const [arrowStartTouched, setArrowStartTouched] = useState(false);

  // Render state
  const [rendering, setRendering] = useState(false);
  const [renderResult, setRenderResult] = useState<AutoEditorRenderResult | null>(null);

  // Check FFmpeg / FFprobe on mount
  useEffect(() => {
    let cancelled = false;
    setCheckingTools(true);
    window.studioApi
      .checkMediaTools()
      .then((res) => {
        if (!cancelled) setToolsStatus(res);
      })
      .catch(() => {
        if (!cancelled) {
          setToolsStatus({ ffmpeg: false, ffprobe: false, ffmpegPath: '', ffprobePath: '' });
        }
      })
      .finally(() => {
        if (!cancelled) setCheckingTools(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Estimated total duration across clips
  const estimatedDurationSec = useMemo(() => {
    return clips.reduce((acc, clip) => {
      const start = Math.max(0, clip.trimStartSec);
      const end = clip.trimEndSec > start ? Math.min(clip.durationSec, clip.trimEndSec) : clip.durationSec;
      const trimmed = Math.max(0, end - start);
      const speed = Math.max(0.75, Math.min(2, clip.speed || 1));
      return acc + trimmed / speed;
    }, 0);
  }, [clips]);

  // Default CTA arrow startSec to last 3s of total duration unless user edited manually
  useEffect(() => {
    if (arrowStartTouched) return;
    const autoStart = estimatedDurationSec > 3 ? Number((estimatedDurationSec - 3).toFixed(1)) : 0;
    setCtaArrow((prev) => ({ ...prev, startSec: autoStart }));
  }, [estimatedDurationSec, arrowStartTouched]);

  const activeStageIndex = useMemo(() => {
    if (!editorProgress || editorProgress.stage === 'error') return -1;
    return EDITOR_STAGES.findIndex((s) => s.key === editorProgress.stage);
  }, [editorProgress]);

  async function handleAddClips() {
    try {
      const res = await window.studioApi.pickVideos({
        multiple: true,
        title: 'Selecionar clipes de vídeo para o Auto-Editor',
      });
      if (res.canceled || res.paths.length === 0) return;

      setAddingClips(true);
      const additions: EditorClipItem[] = [];
      for (const filePath of res.paths) {
        const probed = await window.studioApi.probeVideoFile(filePath);
        const info = probed.ok && probed.data ? probed.data : null;
        if (!info) {
          onNotify(
            'warning',
            `Não foi possível ler metadados de ${basename(filePath)}`,
            probed.error
          );
        }
        additions.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          sourcePath: filePath,
          filename: basename(filePath),
          durationSec: info?.durationSec ?? 0,
          trimStartSec: 0,
          trimEndSec: info?.durationSec ? Number(info.durationSec.toFixed(1)) : 0,
          speed: 1,
          hasAudio: info?.hasAudio ?? true,
        });
      }
      setClips((prev) => [...prev, ...additions]);
    } catch (err) {
      onNotify(
        'error',
        'Erro ao adicionar clipes',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setAddingClips(false);
    }
  }

  function moveClip(index: number, direction: -1 | 1) {
    setClips((prev) => {
      const target = index + direction;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  }

  function removeClip(id: string) {
    setClips((prev) => prev.filter((c) => c.id !== id));
  }

  function updateClip(id: string, patch: Partial<EditorClipItem>) {
    setClips((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }

  async function handlePickAudio(kind: 'voiceover' | 'music') {
    try {
      const res = await window.studioApi.pickAudio({
        title:
          kind === 'voiceover'
            ? 'Selecionar narração / voz (TTS)'
            : 'Selecionar música de fundo',
      });
      if (res.canceled || res.paths.length === 0) return;
      if (kind === 'voiceover') {
        setVoiceoverPath(res.paths[0]);
      } else {
        setMusicPath(res.paths[0]);
      }
    } catch (err) {
      onNotify(
        'error',
        'Erro ao selecionar áudio',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  function handleSelectArrowTarget(target: EditorArrowConfig['target']) {
    const coords = getArrowTargetCoords(target);
    setCtaArrow((prev) => ({
      ...prev,
      target,
      x: target === 'custom' ? prev.x : coords.x,
      y: target === 'custom' ? prev.y : coords.y,
      angle: target === 'custom' ? prev.angle : coords.angle,
    }));
  }

  function handlePullProductScript() {
    if (!activeProject?.scriptText) return;
    setCaptions((prev) => ({
      ...prev,
      enabled: true,
      scriptText: activeProject.scriptText ?? '',
    }));
    onNotify('success', `Roteiro de "${activeProject.name}" carregado nas legendas`);
  }

  async function handleExportVideo() {
    if (clips.length === 0) {
      onNotify('warning', 'Adicione pelo menos 1 clipe de vídeo');
      return;
    }
    if (toolsStatus && !toolsStatus.ffmpeg) {
      onNotify('error', 'FFmpeg não encontrado', 'Instale o FFmpeg para exportar vídeos MP4.');
      return;
    }

    setRendering(true);
    setRenderResult(null);

    try {
      let textPngDataUrl: string | undefined;
      if (textOverlay.enabled && textOverlay.text.trim()) {
        textPngDataUrl = (await renderTextOverlayPng(textOverlay)) ?? undefined;
      }

      let arrowPngDataUrl: string | undefined;
      if (ctaArrow.enabled) {
        arrowPngDataUrl = (await renderArrowOverlayPng(ctaArrow)) ?? undefined;
      }

      const res = await window.studioApi.renderAutoEditorVideo({
        projectSlug: activeProject?.slug,
        clips,
        removeSilences,
        silenceNoiseDb,
        silenceMinSec,
        voiceoverPath: voiceoverPath || undefined,
        voiceoverVolume,
        musicPath: musicPath || undefined,
        musicVolume,
        keepClipAudio,
        clipAudioVolume,
        textOverlay: {
          ...textOverlay,
          pngDataUrl: textPngDataUrl,
        },
        captions,
        ctaArrow: {
          ...ctaArrow,
          pngDataUrl: arrowPngDataUrl,
        },
      });

      if (!res.ok || !res.data) {
        onNotify(
          'error',
          'Falha ao exportar vídeo',
          res.error ?? 'Erro desconhecido durante a renderização.'
        );
        return;
      }

      setRenderResult(res.data);
      onNotify(
        'success',
        'Vídeo MP4 exportado com sucesso!',
        `${formatSec(res.data.durationSec)} · ${formatFileSizeMb(res.data.sizeBytes)}`
      );
    } catch (err) {
      onNotify(
        'error',
        'Erro ao renderizar vídeo',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setRendering(false);
    }
  }

  const toolsReady = Boolean(toolsStatus?.ffmpeg && toolsStatus?.ffprobe);
  const showProgress = rendering || (editorProgress && editorProgress.stage !== 'done');

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-5 animate-studio-in pb-10">
      {/* Header + FFmpeg Status Pill */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-lg font-bold text-zinc-100 tracking-tight">Auto-Editor</h2>
            <span className="px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/35 text-rose-300 text-[11px] font-semibold">
              Passo 5
            </span>
            {activeProject && (
              <span className="px-2.5 py-0.5 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300 text-[11px]">
                Produto: <strong className="text-zinc-100">{activeProject.name}</strong>
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-400 mt-1">
            Monte seu vídeo vertical <strong className="text-zinc-200">1080×1920 MP4</strong> com
            corte de silêncios, narração, música, gancho em texto, legendas ASS e seta CTA piscando.
          </p>
        </div>

        {/* Media Tools Status */}
        <div className="flex items-center gap-2">
          {checkingTools ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-zinc-900 border border-zinc-800 text-[11px] text-zinc-400">
              <Loader2 className="w-3 h-3 animate-spin" />
              Verificando FFmpeg...
            </span>
          ) : toolsReady ? (
            <span
              title={`FFmpeg: ${toolsStatus?.ffmpegPath}`}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-[11px] font-semibold text-emerald-300"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              FFmpeg &amp; FFprobe prontos
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-500/15 border border-amber-500/35 text-[11px] font-semibold text-amber-300">
              <AlertTriangle className="w-3.5 h-3.5" />
              {toolsStatus?.ffmpeg ? 'FFprobe ausente' : 'FFmpeg não detectado'}
            </span>
          )}
        </div>
      </div>

      {/* Warning banner if missing FFmpeg */}
      {!checkingTools && !toolsReady && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-4 py-3 flex items-center gap-3 text-xs text-amber-200">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            O motor de edição local requer <strong>FFmpeg</strong> e <strong>FFprobe</strong>{' '}
            disponíveis no sistema para sondar clipes e exportar o MP4 final.
          </span>
        </div>
      )}

      {/* 2-Column Main Studio Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* LEFT COLUMN: Clips & Audio */}
        <div className="lg:col-span-6 space-y-5">
          {/* Clips Card */}
          <section className="studio-card rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Film className="w-4 h-4 text-rose-400" />
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                  Clipes ({clips.length})
                </h3>
                {clips.length > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-zinc-950 border border-zinc-800 text-[10px] font-mono text-zinc-300">
                    Total est.: {formatSec(estimatedDurationSec)}
                  </span>
                )}
              </div>

              <button
                type="button"
                disabled={addingClips || rendering}
                onClick={() => void handleAddClips()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500 hover:bg-rose-400 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
              >
                {addingClips ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                Adicionar Clipes
              </button>
            </div>

            {clips.length === 0 ? (
              <button
                type="button"
                onClick={() => void handleAddClips()}
                className="w-full py-10 px-4 rounded-xl border border-dashed border-zinc-800 hover:border-rose-500/40 bg-zinc-950/50 hover:bg-zinc-900/50 flex flex-col items-center justify-center gap-2 transition-colors"
              >
                <Film className="w-6 h-6 text-zinc-500" />
                <span className="text-xs font-medium text-zinc-300">
                  Clique para adicionar seus clipes gerados no Flow
                </span>
                <span className="text-[11px] text-zinc-500">
                  Múltiplos arquivos .mp4, .mov ou .webm
                </span>
              </button>
            ) : (
              <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                {clips.map((clip, idx) => (
                  <div
                    key={clip.id}
                    className="rounded-xl bg-zinc-950/80 border border-zinc-800/90 p-3 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-5 h-5 rounded-md bg-rose-500/20 text-rose-200 text-[10px] font-bold flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <span className="text-xs font-semibold text-zinc-100 truncate">
                          {clip.filename}
                        </span>
                        <span className="text-[10px] font-mono text-zinc-500 shrink-0">
                          {formatSec(clip.durationSec)}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveClip(idx, -1)}
                          title="Mover para cima"
                          className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 disabled:opacity-30 transition-colors"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === clips.length - 1}
                          onClick={() => moveClip(idx, 1)}
                          title="Mover para baixo"
                          className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 disabled:opacity-30 transition-colors"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeClip(clip.id)}
                          title="Remover clipe"
                          className="p-1 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-12 gap-2.5 items-center text-[11px]">
                      <label className="col-span-3 space-y-1">
                        <span className="text-zinc-500 block">Início (s)</span>
                        <input
                          type="number"
                          min={0}
                          step={0.1}
                          max={clip.durationSec > 0 ? clip.durationSec : undefined}
                          value={clip.trimStartSec}
                          onChange={(e) =>
                            updateClip(clip.id, {
                              trimStartSec: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-full px-2 py-1 rounded-lg text-[11px] font-mono studio-input"
                        />
                      </label>

                      <label className="col-span-3 space-y-1">
                        <span className="text-zinc-500 block">Fim (s)</span>
                        <input
                          type="number"
                          min={0}
                          step={0.1}
                          max={clip.durationSec > 0 ? clip.durationSec : undefined}
                          value={clip.trimEndSec}
                          onChange={(e) =>
                            updateClip(clip.id, {
                              trimEndSec: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-full px-2 py-1 rounded-lg text-[11px] font-mono studio-input"
                        />
                      </label>

                      <label className="col-span-6 space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-zinc-500">Velocidade</span>
                          <span className="font-mono text-rose-300 font-semibold">
                            {clip.speed.toFixed(2)}x
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.75}
                          max={2.0}
                          step={0.05}
                          value={clip.speed}
                          onChange={(e) =>
                            updateClip(clip.id, { speed: Number(e.target.value) })
                          }
                          className="w-full accent-rose-500"
                        />
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Auto Silence Removal Card */}
          <section className="studio-card rounded-2xl p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Scissors className="w-4 h-4 text-amber-400" />
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                  Corte automático de silêncios
                </h3>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={removeSilences}
                  onChange={(e) => setRemoveSilences(e.target.checked)}
                  className="accent-rose-500 rounded"
                />
                Ativar
              </label>
            </div>

            {removeSilences && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <label className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-400">Limite (dB)</span>
                    <span className="font-mono text-amber-300 font-semibold">
                      {silenceNoiseDb} dB
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-45}
                    max={-20}
                    step={1}
                    value={silenceNoiseDb}
                    onChange={(e) => setSilenceNoiseDb(Number(e.target.value))}
                    className="w-full accent-rose-500"
                  />
                </label>

                <label className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-400">Duração mínima</span>
                    <span className="font-mono text-amber-300 font-semibold">
                      {silenceMinSec.toFixed(2)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={1.5}
                    step={0.05}
                    value={silenceMinSec}
                    onChange={(e) => setSilenceMinSec(Number(e.target.value))}
                    className="w-full accent-rose-500"
                  />
                </label>
              </div>
            )}
          </section>

          {/* Audio & Soundtrack Card */}
          <section className="studio-card rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-sky-400" />
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                Áudio &amp; Trilha
              </h3>
            </div>

            {/* Keep original clip audio */}
            <div className="rounded-xl bg-zinc-950/70 border border-zinc-800/80 p-3 space-y-2.5">
              <label className="flex items-center justify-between gap-2 text-xs text-zinc-200 cursor-pointer">
                <span>Manter áudio original dos clipes</span>
                <input
                  type="checkbox"
                  checked={keepClipAudio}
                  onChange={(e) => setKeepClipAudio(e.target.checked)}
                  className="accent-rose-500 rounded"
                />
              </label>
              {keepClipAudio && (
                <div className="flex items-center gap-3 text-[11px]">
                  <span className="text-zinc-400 w-16 shrink-0">Volume</span>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.05}
                    value={clipAudioVolume}
                    onChange={(e) => setClipAudioVolume(Number(e.target.value))}
                    className="flex-1 accent-rose-500"
                  />
                  <span className="font-mono text-zinc-200 w-10 text-right">
                    {Math.round(clipAudioVolume * 100)}%
                  </span>
                </div>
              )}
            </div>

            {/* Voiceover / TTS */}
            <div className="rounded-xl bg-zinc-950/70 border border-zinc-800/80 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-200">
                  <Mic className="w-3.5 h-3.5 text-rose-400" />
                  Narração / Voz (TTS)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handlePickAudio('voiceover')}
                    className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] font-medium transition-colors"
                  >
                    {voiceoverPath ? 'Trocar' : 'Escolher áudio'}
                  </button>
                  {voiceoverPath && (
                    <button
                      type="button"
                      onClick={() => setVoiceoverPath('')}
                      className="p-1 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10"
                      title="Remover narração"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
              {voiceoverPath && (
                <>
                  <p className="text-[11px] font-mono text-zinc-400 truncate">
                    {basename(voiceoverPath)}
                  </p>
                  <div className="flex items-center gap-3 text-[11px]">
                    <span className="text-zinc-400 w-16 shrink-0">Volume</span>
                    <input
                      type="range"
                      min={0}
                      max={2}
                      step={0.05}
                      value={voiceoverVolume}
                      onChange={(e) => setVoiceoverVolume(Number(e.target.value))}
                      className="flex-1 accent-rose-500"
                    />
                    <span className="font-mono text-zinc-200 w-10 text-right">
                      {Math.round(voiceoverVolume * 100)}%
                    </span>
                  </div>
                </>
              )}
            </div>

            {/* Background Music */}
            <div className="rounded-xl bg-zinc-950/70 border border-zinc-800/80 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-200">
                  <Music className="w-3.5 h-3.5 text-emerald-400" />
                  Música de fundo
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handlePickAudio('music')}
                    className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-[11px] font-medium transition-colors"
                  >
                    {musicPath ? 'Trocar' : 'Escolher áudio'}
                  </button>
                  {musicPath && (
                    <button
                      type="button"
                      onClick={() => setMusicPath('')}
                      className="p-1 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10"
                      title="Remover música"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
              {musicPath && (
                <>
                  <p className="text-[11px] font-mono text-zinc-400 truncate">
                    {basename(musicPath)}
                  </p>
                  <div className="flex items-center gap-3 text-[11px]">
                    <span className="text-zinc-400 w-16 shrink-0">Volume</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={musicVolume}
                      onChange={(e) => setMusicVolume(Number(e.target.value))}
                      className="flex-1 accent-rose-500"
                    />
                    <span className="font-mono text-zinc-200 w-10 text-right">
                      {Math.round(musicVolume * 100)}%
                    </span>
                  </div>
                </>
              )}
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN: Overlays & Export */}
        <div className="lg:col-span-6 space-y-5">
          {/* Hook Text Overlay Card */}
          <section className="studio-card rounded-2xl p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Type className="w-4 h-4 text-rose-400" />
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                  Texto na Tela (Hook)
                </h3>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={textOverlay.enabled}
                  onChange={(e) =>
                    setTextOverlay((prev) => ({ ...prev, enabled: e.target.checked }))
                  }
                  className="accent-rose-500 rounded"
                />
                Ativar
              </label>
            </div>

            {textOverlay.enabled && (
              <div className="space-y-3 pt-1">
                <input
                  type="text"
                  value={textOverlay.text}
                  onChange={(e) =>
                    setTextOverlay((prev) => ({ ...prev, text: e.target.value }))
                  }
                  placeholder="Digite o hook (suporta emojis 🔥✨)..."
                  className="w-full px-3 py-2 rounded-xl text-xs studio-input"
                />

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-[11px]">
                  <label className="space-y-1">
                    <span className="text-zinc-400 block">Posição</span>
                    <select
                      value={textOverlay.position}
                      onChange={(e) =>
                        setTextOverlay((prev) => ({
                          ...prev,
                          position: e.target.value as EditorTextOverlay['position'],
                        }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg text-xs studio-input"
                    >
                      <option value="top">Topo</option>
                      <option value="center">Centro</option>
                      <option value="bottom">Base</option>
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-zinc-400 block">Início (s)</span>
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      value={textOverlay.startSec}
                      onChange={(e) =>
                        setTextOverlay((prev) => ({
                          ...prev,
                          startSec: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg text-xs font-mono studio-input"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-zinc-400 block">Fim (0 = todo)</span>
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      value={textOverlay.endSec}
                      onChange={(e) =>
                        setTextOverlay((prev) => ({
                          ...prev,
                          endSec: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg text-xs font-mono studio-input"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[11px] items-center">
                  <label className="space-y-1">
                    <span className="text-zinc-400 block">Fonte ({textOverlay.fontSize}px)</span>
                    <input
                      type="range"
                      min={28}
                      max={96}
                      step={2}
                      value={textOverlay.fontSize}
                      onChange={(e) =>
                        setTextOverlay((prev) => ({
                          ...prev,
                          fontSize: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-rose-500"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-zinc-400 block">Cor Texto</span>
                    <input
                      type="color"
                      value={textOverlay.textColor}
                      onChange={(e) =>
                        setTextOverlay((prev) => ({ ...prev, textColor: e.target.value }))
                      }
                      className="w-full h-8 rounded-lg bg-zinc-950 border border-zinc-800 cursor-pointer p-0.5"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-zinc-400 block">Cor Fundo</span>
                    <input
                      type="color"
                      value={textOverlay.bgColor}
                      onChange={(e) =>
                        setTextOverlay((prev) => ({ ...prev, bgColor: e.target.value }))
                      }
                      className="w-full h-8 rounded-lg bg-zinc-950 border border-zinc-800 cursor-pointer p-0.5"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-zinc-400 block">
                      Opac. ({Math.round(textOverlay.bgOpacity * 100)}%)
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={textOverlay.bgOpacity}
                      onChange={(e) =>
                        setTextOverlay((prev) => ({
                          ...prev,
                          bgOpacity: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-rose-500"
                    />
                  </label>
                </div>
              </div>
            )}
          </section>

          {/* Auto Captions (ASS) Card */}
          <section className="studio-card rounded-2xl p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Subtitles className="w-4 h-4 text-sky-400" />
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                  Legendas Automáticas (ASS)
                </h3>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={captions.enabled}
                  onChange={(e) =>
                    setCaptions((prev) => ({ ...prev, enabled: e.target.checked }))
                  }
                  className="accent-rose-500 rounded"
                />
                Ativar
              </label>
            </div>

            {captions.enabled && (
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-zinc-400">Roteiro para sincronização</span>
                  {activeProject?.scriptText && (
                    <button
                      type="button"
                      onClick={handlePullProductScript}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-200 text-[11px] font-medium transition-colors"
                    >
                      <Wand2 className="w-3 h-3" />
                      Puxar roteiro do produto
                    </button>
                  )}
                </div>

                <textarea
                  rows={3}
                  value={captions.scriptText}
                  onChange={(e) =>
                    setCaptions((prev) => ({ ...prev, scriptText: e.target.value }))
                  }
                  placeholder="Cole aqui o texto falado para gerar legendas dinâmicas palavra a palavra..."
                  className="w-full px-3 py-2 rounded-xl text-xs studio-input resize-y"
                />

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-[11px]">
                  <label className="space-y-1">
                    <span className="text-zinc-400 block">Posição</span>
                    <select
                      value={captions.position}
                      onChange={(e) =>
                        setCaptions((prev) => ({
                          ...prev,
                          position: e.target.value as EditorCaptionsConfig['position'],
                        }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg text-xs studio-input"
                    >
                      <option value="bottom">Base</option>
                      <option value="center">Centro</option>
                      <option value="top">Topo</option>
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-zinc-400 block">
                      Fonte ({captions.fontSize}px)
                    </span>
                    <input
                      type="range"
                      min={30}
                      max={84}
                      step={2}
                      value={captions.fontSize}
                      onChange={(e) =>
                        setCaptions((prev) => ({ ...prev, fontSize: Number(e.target.value) }))
                      }
                      className="w-full accent-rose-500 mt-1.5"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-zinc-400 block">
                      Palavras/bloco ({captions.wordsPerChunk})
                    </span>
                    <input
                      type="range"
                      min={2}
                      max={5}
                      step={1}
                      value={captions.wordsPerChunk}
                      onChange={(e) =>
                        setCaptions((prev) => ({
                          ...prev,
                          wordsPerChunk: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-rose-500 mt-1.5"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-3 gap-2.5 text-[11px]">
                  <label className="space-y-1">
                    <span className="text-zinc-400 block">Cor Texto</span>
                    <input
                      type="color"
                      value={captions.textColor}
                      onChange={(e) =>
                        setCaptions((prev) => ({ ...prev, textColor: e.target.value }))
                      }
                      className="w-full h-8 rounded-lg bg-zinc-950 border border-zinc-800 cursor-pointer p-0.5"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-zinc-400 block">Contorno</span>
                    <input
                      type="color"
                      value={captions.outlineColor}
                      onChange={(e) =>
                        setCaptions((prev) => ({ ...prev, outlineColor: e.target.value }))
                      }
                      className="w-full h-8 rounded-lg bg-zinc-950 border border-zinc-800 cursor-pointer p-0.5"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-zinc-400 block">Destaque</span>
                    <input
                      type="color"
                      value={captions.highlightColor}
                      onChange={(e) =>
                        setCaptions((prev) => ({ ...prev, highlightColor: e.target.value }))
                      }
                      className="w-full h-8 rounded-lg bg-zinc-950 border border-zinc-800 cursor-pointer p-0.5"
                    />
                  </label>
                </div>
              </div>
            )}
          </section>

          {/* CTA Blinking Arrow Card */}
          <section className="studio-card rounded-2xl p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MousePointerClick className="w-4 h-4 text-emerald-400" />
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                  Seta Piscando CTA (AQUI / Carrinho)
                </h3>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ctaArrow.enabled}
                  onChange={(e) =>
                    setCtaArrow((prev) => ({ ...prev, enabled: e.target.checked }))
                  }
                  className="accent-rose-500 rounded"
                />
                Ativar
              </label>
            </div>

            {ctaArrow.enabled && (
              <div className="space-y-3 pt-1">
                <div className="grid grid-cols-3 gap-1.5 bg-zinc-950/80 p-1 rounded-xl border border-zinc-800">
                  {(
                    [
                      { key: 'cart_left', label: 'Carrinho Esquerda' },
                      { key: 'cart_right', label: 'Carrinho Direita' },
                      { key: 'custom', label: 'Customizado' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => handleSelectArrowTarget(opt.key)}
                      className={`px-2 py-1.5 rounded-lg text-[11px] font-medium transition-colors ${
                        ctaArrow.target === opt.key
                          ? 'bg-rose-500 text-white'
                          : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[11px] items-end">
                  <label className="space-y-1">
                    <span className="text-zinc-400 block">Texto CTA</span>
                    <input
                      type="text"
                      value={ctaArrow.label}
                      onChange={(e) =>
                        setCtaArrow((prev) => ({ ...prev, label: e.target.value }))
                      }
                      placeholder="AQUI"
                      className="w-full px-2.5 py-1.5 rounded-lg text-xs studio-input"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-zinc-400 block">Cor</span>
                    <input
                      type="color"
                      value={ctaArrow.color}
                      onChange={(e) =>
                        setCtaArrow((prev) => ({ ...prev, color: e.target.value }))
                      }
                      className="w-full h-8 rounded-lg bg-zinc-950 border border-zinc-800 cursor-pointer p-0.5"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-zinc-400 block">Início (s)</span>
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      value={ctaArrow.startSec}
                      onChange={(e) => {
                        setArrowStartTouched(true);
                        setCtaArrow((prev) => ({
                          ...prev,
                          startSec: Math.max(0, Number(e.target.value) || 0),
                        }));
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg text-xs font-mono studio-input"
                    />
                  </label>

                  <label className="flex items-center gap-2 pb-1.5 text-xs text-zinc-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ctaArrow.blink}
                      onChange={(e) =>
                        setCtaArrow((prev) => ({ ...prev, blink: e.target.checked }))
                      }
                      className="accent-rose-500 rounded"
                    />
                    Piscar
                  </label>
                </div>

                {ctaArrow.target === 'custom' && (
                  <div className="grid grid-cols-3 gap-2.5 text-[11px]">
                    <label className="space-y-1">
                      <span className="text-zinc-400 block">X (0–1080)</span>
                      <input
                        type="number"
                        value={ctaArrow.x}
                        onChange={(e) =>
                          setCtaArrow((prev) => ({ ...prev, x: Number(e.target.value) || 0 }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg text-xs font-mono studio-input"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-zinc-400 block">Y (0–1920)</span>
                      <input
                        type="number"
                        value={ctaArrow.y}
                        onChange={(e) =>
                          setCtaArrow((prev) => ({ ...prev, y: Number(e.target.value) || 0 }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg text-xs font-mono studio-input"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-zinc-400 block">Ângulo (°)</span>
                      <input
                        type="number"
                        value={ctaArrow.angle}
                        onChange={(e) =>
                          setCtaArrow((prev) => ({
                            ...prev,
                            angle: Number(e.target.value) || 0,
                          }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg text-xs font-mono studio-input"
                      />
                    </label>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Export Final MP4 Card */}
          <section className="studio-card rounded-2xl p-5 border border-rose-500/30 bg-gradient-to-br from-zinc-900/90 to-rose-950/20 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-zinc-100">
                  Exportar MP4 Final (1080×1920)
                </h3>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  {clips.length} clipe(s) · Duração estimada{' '}
                  <strong className="text-zinc-200">{formatSec(estimatedDurationSec)}</strong>
                </p>
              </div>

              <button
                type="button"
                disabled={rendering || clips.length === 0 || (toolsStatus !== null && !toolsReady)}
                onClick={() => void handleExportVideo()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-500 hover:bg-rose-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-white text-xs font-semibold shadow-lg shadow-rose-500/20 disabled:shadow-none transition-all"
              >
                {rendering ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Renderizando...
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    Exportar MP4 Final
                  </>
                )}
              </button>
            </div>

            {/* Live Progress Bar */}
            {showProgress && editorProgress && (
              <div className="rounded-xl bg-zinc-950/90 border border-zinc-800 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span
                    className={
                      editorProgress.stage === 'error'
                        ? 'text-rose-300 font-medium'
                        : 'text-zinc-200 font-medium flex items-center gap-2'
                    }
                  >
                    {editorProgress.stage !== 'error' && editorProgress.stage !== 'done' && (
                      <Loader2 className="w-3.5 h-3.5 text-sky-400 animate-spin" />
                    )}
                    {editorProgress.message}
                  </span>
                  <span className="font-mono text-[11px] text-zinc-400">
                    {Math.round(editorProgress.percent)}%
                  </span>
                </div>

                <div className="h-2 rounded-full bg-zinc-900 overflow-hidden border border-zinc-800">
                  <div
                    className={`h-full transition-all duration-300 ${
                      editorProgress.stage === 'error'
                        ? 'bg-rose-500'
                        : editorProgress.stage === 'done'
                        ? 'bg-emerald-500'
                        : 'bg-gradient-to-r from-rose-500 to-emerald-400'
                    }`}
                    style={{ width: `${Math.max(2, Math.min(100, editorProgress.percent))}%` }}
                  />
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {EDITOR_STAGES.map((stage, idx) => {
                    const isCurrent = editorProgress.stage === stage.key;
                    const isDone = activeStageIndex > idx || editorProgress.stage === 'done';
                    return (
                      <span
                        key={stage.key}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-medium border ${
                          isCurrent
                            ? 'bg-sky-500/15 text-sky-300 border-sky-500/35'
                            : isDone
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

            {/* Render Result Banner */}
            {renderResult && (
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/35 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                    <CheckCircle2 className="w-4 h-4" />
                    Vídeo exportado com sucesso!
                  </div>
                  <p className="text-[11px] font-mono text-zinc-300 truncate">
                    {basename(renderResult.outputPath)}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-300">
                    <span className="px-2 py-0.5 rounded bg-zinc-950/80 border border-zinc-800 font-mono">
                      {formatSec(renderResult.durationSec)}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-zinc-950/80 border border-zinc-800 font-mono">
                      {formatFileSizeMb(renderResult.sizeBytes)}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-zinc-950/80 border border-zinc-800 font-mono">
                      {renderResult.cutsApplied} corte(s) aplicado(s)
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void window.studioApi.openPath(renderResult.outputPath)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold shrink-0 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Abrir vídeo
                </button>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
