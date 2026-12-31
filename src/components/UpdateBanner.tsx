import { ArrowDownToLine, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import type { UpdateState } from '@shared/types';

interface UpdateBannerProps {
  updateState: UpdateState;
  onDownload: () => void;
  onInstall: () => void;
}

export function UpdateBanner({ updateState, onDownload, onInstall }: UpdateBannerProps) {
  if (
    updateState.status !== 'available' &&
    updateState.status !== 'downloading' &&
    updateState.status !== 'downloaded'
  ) {
    return null;
  }

  const versionLabel = updateState.availableVersion ? `v${updateState.availableVersion}` : '';
  const percent = Math.round(updateState.downloadPercent ?? 0);

  return (
    <div className="shrink-0 bg-gradient-to-r from-rose-500/15 via-rose-500/10 to-amber-500/10 border-b border-rose-500/30 px-5 py-2 flex items-center justify-between gap-4">
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-6 h-6 rounded-lg bg-rose-500/20 border border-rose-500/35 flex items-center justify-center text-rose-300 shrink-0">
          {updateState.status === 'downloading' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Sparkles className="w-3.5 h-3.5" />
          )}
        </div>
        <div className="min-w-0 text-xs">
          {updateState.status === 'available' && (
            <span className="text-zinc-100 font-medium">
              Nova versão disponível {versionLabel && <strong className="text-rose-300">{versionLabel}</strong>}
              <span className="text-zinc-400 ml-1.5">
                (atual v{updateState.currentVersion})
              </span>
            </span>
          )}
          {updateState.status === 'downloading' && (
            <div className="flex items-center gap-3">
              <span className="text-zinc-100 font-medium">
                Baixando atualização {versionLabel}... {percent}%
              </span>
              <div className="w-32 h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-rose-500 transition-all duration-200"
                  style={{ width: `${Math.min(100, Math.max(0, percent))}%` }}
                />
              </div>
            </div>
          )}
          {updateState.status === 'downloaded' && (
            <span className="text-zinc-100 font-medium">
              Nova versão {versionLabel} pronta para instalar —{' '}
              <span className="text-emerald-300">Atualizar e reiniciar</span>
            </span>
          )}
        </div>
      </div>

      <div className="shrink-0">
        {updateState.status === 'available' && (
          <button
            type="button"
            onClick={onDownload}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold transition-colors"
          >
            <ArrowDownToLine className="w-3.5 h-3.5" />
            Baixar atualização
          </button>
        )}
        {updateState.status === 'downloaded' && (
          <button
            type="button"
            onClick={onInstall}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Atualizar e reiniciar
          </button>
        )}
      </div>
    </div>
  );
}
