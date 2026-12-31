import { app } from 'electron';
import { autoUpdater } from 'electron-updater';
import type { UpdateState } from '../../src/shared/types';

export interface AppUpdaterController {
  getState: () => UpdateState;
  checkForUpdates: () => Promise<UpdateState>;
  downloadUpdate: () => Promise<UpdateState>;
  installUpdate: () => void;
}

export interface CreateAppUpdaterOptions {
  onStateChange: (state: UpdateState) => void;
}

function formatReleaseNotes(
  notes: string | Array<{ version?: string; note?: string | null }> | null | undefined
): string | undefined {
  if (!notes) return undefined;
  if (typeof notes === 'string') {
    const trimmed = notes.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (Array.isArray(notes)) {
    const parts = notes
      .map((item) => {
        const body = (item.note ?? '').trim();
        if (!body) return '';
        return item.version ? `v${item.version}\n${body}` : body;
      })
      .filter((entry) => entry.length > 0);
    return parts.length > 0 ? parts.join('\n\n') : undefined;
  }
  return undefined;
}

export function createAppUpdater(options: CreateAppUpdaterOptions): AppUpdaterController {
  const currentVersion = app.getVersion();
  const isPackaged = app.isPackaged;

  let state: UpdateState = {
    status: isPackaged ? 'idle' : 'dev-mode',
    currentVersion,
  };

  const emit = (next: UpdateState) => {
    state = next;
    options.onStateChange({ ...state });
  };

  if (isPackaged) {
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;

    autoUpdater.on('checking-for-update', () => {
      emit({
        status: 'checking',
        currentVersion,
      });
    });

    autoUpdater.on('update-available', (info) => {
      emit({
        status: 'available',
        currentVersion,
        availableVersion: info.version,
        releaseNotes: formatReleaseNotes(info.releaseNotes),
        downloadPercent: 0,
      });
    });

    autoUpdater.on('update-not-available', () => {
      emit({
        status: 'not-available',
        currentVersion,
      });
    });

    autoUpdater.on('download-progress', (progress) => {
      emit({
        ...state,
        status: 'downloading',
        downloadPercent: Math.max(0, Math.min(100, Math.round(progress.percent))),
        error: undefined,
      });
    });

    autoUpdater.on('update-downloaded', (event) => {
      emit({
        status: 'downloaded',
        currentVersion,
        availableVersion: event.version,
        releaseNotes: formatReleaseNotes(event.releaseNotes) ?? state.releaseNotes,
        downloadPercent: 100,
      });
    });

    autoUpdater.on('error', (error) => {
      emit({
        ...state,
        status: 'error',
        error: error?.message ? error.message : String(error),
      });
    });
  }

  function getState(): UpdateState {
    return { ...state };
  }

  async function checkForUpdates(): Promise<UpdateState> {
    if (!isPackaged) {
      emit({ status: 'dev-mode', currentVersion });
      return getState();
    }

    try {
      emit({ status: 'checking', currentVersion });
      await autoUpdater.checkForUpdates();
    } catch (error) {
      emit({
        ...state,
        status: 'error',
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return getState();
  }

  async function downloadUpdate(): Promise<UpdateState> {
    if (!isPackaged) {
      emit({ status: 'dev-mode', currentVersion });
      return getState();
    }

    try {
      emit({
        ...state,
        status: 'downloading',
        downloadPercent: state.downloadPercent ?? 0,
        error: undefined,
      });
      await autoUpdater.downloadUpdate();
    } catch (error) {
      emit({
        ...state,
        status: 'error',
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return getState();
  }

  function installUpdate(): void {
    if (!isPackaged) return;
    autoUpdater.quitAndInstall(false, true);
  }

  return {
    getState,
    checkForUpdates,
    downloadUpdate,
    installUpdate,
  };
}
