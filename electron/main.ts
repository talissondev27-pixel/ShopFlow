import {
  BrowserWindow,
  Notification,
  app,
  clipboard,
  dialog,
  ipcMain,
  protocol,
  shell,
} from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  AutoEditorProgress,
  AutoEditorRenderRequest,
  CreateProductInput,
  ExtractFormatProgress,
  FileDialogResult,
  FlowWorkerState,
  IpcResult,
  ModelAngle,
  ProductProject,
  SaveTextResult,
  TakeType,
  UpdateSettingsInput,
  UpdateState,
  VideoDuration,
  VideoFormatBlueprint,
  VideoPreset,
} from '../src/shared/types';
import { renderAutoEditorVideo } from './editor/autoEditor';
import { extractFormatFromVideo } from './formats/formatExtractor';
import {
  deleteFormat,
  ensureFormatsLibrary,
  getFormat,
  listFormats,
  saveFormat,
} from './formats/formatStore';
import { checkMediaTools, probeMedia } from './formats/mediaTools';
import { generateImagePrompt } from './prompts/imagePrompts';
import { generateVideoPrompt } from './prompts/videoPrompts';
import {
  inspectFrameWithAntigravity,
  listAntigravityModels,
  testAntigravityConnection,
} from './qa/antigravityQa';
import { inspectFrameWithGemini, testGeminiApiKey } from './qa/geminiQa';
import { createPreferencesManager } from './store/preferences';
import type { PreferencesManager } from './store/preferences';
import {
  createProduct,
  deleteProduct,
  ensureWorkspaceLayout,
  exportVideoPromptsTxt,
  getBaseModel,
  getProduct,
  isPathInsideWorkspace,
  listProducts,
  removeBaseModelImage,
  resolveProjectFilePath,
  saveBaseModelImage,
  saveManualFrame,
  saveProduct,
  updateBaseModelMetadata,
} from './store/workspace';
import { createAppUpdater } from './updater/autoUpdater';
import type { AppUpdaterController } from './updater/autoUpdater';
import { FlowWorker } from './worker/flowWorker';

// Pin userData to a fixed folder so future renames never disconnect flow-profile or wipe preferences.
app.setPath('userData', path.join(app.getPath('appData'), 'shopflow'));

// Register studio-media:// as a privileged scheme before app is ready.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'studio-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

const MEDIA_MIME_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
};

let mainWindow: BrowserWindow | null = null;
let preferences: PreferencesManager;
let flowWorker: FlowWorker;
let appUpdater: AppUpdaterController;
let isDisposingForQuit = false;

function sendToRenderer(channel: 'worker:state', payload: FlowWorkerState): void;
function sendToRenderer(channel: 'project:updated', payload: ProductProject): void;
function sendToRenderer(channel: 'updater:state', payload: UpdateState): void;
function sendToRenderer(channel: 'formats:extractProgress', payload: ExtractFormatProgress): void;
function sendToRenderer(channel: 'editor:renderProgress', payload: AutoEditorProgress): void;
function sendToRenderer(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function showDesktopNotification(title: string, body: string): void {
  try {
    if (Notification.isSupported()) {
      const notification = new Notification({ title, body });
      notification.show();
    }
  } catch {
    // Ignore notification errors on unsupported desktop environments.
  }
}

function isAllowedOpenPath(targetPath: string, prefs: PreferencesManager): boolean {
  const resolved = path.resolve(targetPath);
  const rootFolder = prefs.getSettings().rootFolder;
  const userDataDir = app.getPath('userData');
  const bundledConfigDir = app.isPackaged
    ? path.join(process.resourcesPath, 'config')
    : path.join(app.getAppPath(), 'config');

  return (
    isPathInsideWorkspace(rootFolder, resolved) ||
    isPathInsideWorkspace(userDataDir, resolved) ||
    isPathInsideWorkspace(bundledConfigDir, resolved)
  );
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#09090b',
    title: 'ShopFlow',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void win.loadURL(devServerUrl);
  } else {
    void win.loadFile(path.join(app.getAppPath(), 'dist', 'index.html'));
  }

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  mainWindow = win;
  return win;
}

function registerStudioMediaProtocol(): void {
  protocol.handle('studio-media', async (request) => {
    try {
      const parsedUrl = new URL(request.url);
      const rawPath = parsedUrl.searchParams.get('path');
      if (!rawPath) {
        return new Response('Missing path parameter', { status: 400 });
      }

      const rootFolder = preferences.getSettings().rootFolder;
      const resolvedPath = path.resolve(rawPath);

      if (!isPathInsideWorkspace(rootFolder, resolvedPath)) {
        return new Response('Forbidden: path outside workspace', { status: 403 });
      }

      const ext = path.extname(resolvedPath).toLowerCase();
      const mimeType = MEDIA_MIME_TYPES[ext];
      if (!mimeType) {
        return new Response('Unsupported media type', { status: 415 });
      }

      // Guard against symlinks escaping the workspace directory.
      let realRoot: string;
      let realTarget: string;
      try {
        [realRoot, realTarget] = await Promise.all([
          fs.realpath(rootFolder),
          fs.realpath(resolvedPath),
        ]);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          return new Response('Not found', { status: 404 });
        }
        return new Response('Access error', { status: 403 });
      }

      if (!isPathInsideWorkspace(realRoot, realTarget)) {
        return new Response('Forbidden: symlink outside workspace', { status: 403 });
      }

      const data = await fs.readFile(realTarget);
      return new Response(new Uint8Array(data), {
        status: 200,
        headers: {
          'Content-Type': mimeType,
          'Cache-Control': 'no-store',
        },
      });
    } catch {
      return new Response('Internal media protocol error', { status: 500 });
    }
  });
}

function registerIpcHandlers(): void {
  // ---- App & Utility ----
  ipcMain.handle('app:getVersion', () => app.getVersion());

  ipcMain.handle('dialog:pickFolder', async (_event, title?: string): Promise<string | null> => {
    const win = BrowserWindow.getFocusedWindow() ?? mainWindow;
    const options: Electron.OpenDialogOptions = {
      title: title ?? 'Selecionar pasta',
      properties: ['openDirectory', 'createDirectory'],
    };
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  });

  ipcMain.handle(
    'dialog:pickImages',
    async (_event, options?: { multiple?: boolean; title?: string }): Promise<FileDialogResult> => {
      const win = BrowserWindow.getFocusedWindow() ?? mainWindow;
      const properties: Electron.OpenDialogOptions['properties'] = ['openFile'];
      if (options?.multiple) {
        properties.push('multiSelections');
      }
      const dialogOptions: Electron.OpenDialogOptions = {
        title: options?.title ?? 'Selecionar imagens',
        properties,
        filters: [
          {
            name: 'Imagens',
            extensions: ['png', 'jpg', 'jpeg', 'webp', 'heic', 'heif', 'avif'],
          },
        ],
      };
      const result = win
        ? await dialog.showOpenDialog(win, dialogOptions)
        : await dialog.showOpenDialog(dialogOptions);

      return {
        canceled: result.canceled,
        paths: result.filePaths,
      };
    }
  );

  ipcMain.handle(
    'dialog:pickVideos',
    async (_event, options?: { multiple?: boolean; title?: string }): Promise<FileDialogResult> => {
      const win = BrowserWindow.getFocusedWindow() ?? mainWindow;
      const properties: Electron.OpenDialogOptions['properties'] = ['openFile'];
      if (options?.multiple) {
        properties.push('multiSelections');
      }
      const dialogOptions: Electron.OpenDialogOptions = {
        title: options?.title ?? 'Selecionar vídeos',
        properties,
        filters: [
          {
            name: 'Vídeos',
            extensions: ['mp4', 'mov', 'webm', 'mkv', 'm4v'],
          },
        ],
      };
      const result = win
        ? await dialog.showOpenDialog(win, dialogOptions)
        : await dialog.showOpenDialog(dialogOptions);

      return {
        canceled: result.canceled,
        paths: result.filePaths,
      };
    }
  );

  ipcMain.handle(
    'dialog:pickAudio',
    async (_event, options?: { title?: string }): Promise<FileDialogResult> => {
      const win = BrowserWindow.getFocusedWindow() ?? mainWindow;
      const dialogOptions: Electron.OpenDialogOptions = {
        title: options?.title ?? 'Selecionar áudio',
        properties: ['openFile'],
        filters: [
          {
            name: 'Áudio',
            extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac'],
          },
        ],
      };
      const result = win
        ? await dialog.showOpenDialog(win, dialogOptions)
        : await dialog.showOpenDialog(dialogOptions);

      return {
        canceled: result.canceled,
        paths: result.filePaths,
      };
    }
  );

  ipcMain.handle('shell:openPath', async (_event, targetPath: string): Promise<void> => {
    if (!targetPath || typeof targetPath !== 'string') return;
    const resolved = path.resolve(targetPath);
    if (!isAllowedOpenPath(resolved, preferences)) {
      throw new Error('Acesso negado: caminho fora dos diretórios permitidos do aplicativo.');
    }
    const err = await shell.openPath(resolved);
    if (err) {
      throw new Error(`Não foi possível abrir o caminho: ${err}`);
    }
  });

  ipcMain.handle('clipboard:writeText', (_event, text: string): void => {
    clipboard.writeText(typeof text === 'string' ? text : '');
  });

  // ---- Settings & Secrets ----
  ipcMain.handle('settings:get', () => preferences.getSettings());

  ipcMain.handle('settings:update', async (_event, patch: UpdateSettingsInput) => {
    const updated = preferences.updateSettings(patch);
    await ensureWorkspaceLayout(updated.rootFolder);
    return updated;
  });

  ipcMain.handle('settings:setGeminiApiKey', (_event, apiKey: string) =>
    preferences.setGeminiApiKey(apiKey)
  );

  ipcMain.handle('settings:clearGeminiApiKey', () => preferences.clearGeminiApiKey());

  ipcMain.handle('settings:testGeminiConnection', async () => {
    const apiKey = preferences.getGeminiApiKey();
    if (!apiKey) {
      return {
        ok: false,
        message: 'Nenhuma chave da API Gemini configurada. Salve uma chave primeiro.',
      };
    }
    const model = preferences.getSettings().geminiModel;
    return testGeminiApiKey(apiKey, model);
  });

  ipcMain.handle('settings:testAntigravityConnection', async () => {
    const settings = preferences.getSettings();
    return testAntigravityConnection(settings.agyExecutablePath, settings.agyModel);
  });

  ipcMain.handle('settings:listAntigravityModels', async () => {
    const settings = preferences.getSettings();
    return listAntigravityModels(settings.agyExecutablePath);
  });

  ipcMain.handle('settings:readSelectorsConfig', () => preferences.readSelectorsConfig());

  ipcMain.handle('settings:saveSelectorsConfig', (_event, content: string) =>
    preferences.saveSelectorsConfig(content)
  );

  // ---- Base Model (_BASE_MODELO) ----
  ipcMain.handle('baseModel:get', () => getBaseModel(preferences.getSettings().rootFolder));

  ipcMain.handle('baseModel:saveImage', (_event, angle: ModelAngle, sourcePath: string) =>
    saveBaseModelImage(preferences.getSettings().rootFolder, angle, sourcePath)
  );

  ipcMain.handle('baseModel:removeImage', (_event, angle: ModelAngle) =>
    removeBaseModelImage(preferences.getSettings().rootFolder, angle)
  );

  ipcMain.handle(
    'baseModel:updateMetadata',
    (
      _event,
      patch: {
        name?: string;
        notes?: string;
        skinTone?: string;
        bodyBuild?: string;
        defaultSetting?: string;
      }
    ) => updateBaseModelMetadata(preferences.getSettings().rootFolder, patch)
  );

  // ---- Products ----
  ipcMain.handle('products:list', () => listProducts(preferences.getSettings().rootFolder));

  ipcMain.handle('products:get', (_event, slug: string) =>
    getProduct(preferences.getSettings().rootFolder, slug)
  );

  ipcMain.handle(
    'products:create',
    async (_event, input: CreateProductInput): Promise<IpcResult<ProductProject>> => {
      try {
        const settings = preferences.getSettings();
        const project = await createProduct(settings.rootFolder, input, {
          maxRetries: settings.maxRetries,
          defaultVideoDuration: settings.defaultVideoDuration,
        });
        sendToRenderer('project:updated', project);
        return { ok: true, data: project };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    }
  );

  ipcMain.handle(
    'products:delete',
    async (_event, slug: string): Promise<IpcResult<boolean>> => {
      try {
        const workerState = flowWorker.getState();
        if (
          workerState.activeProjectSlug === slug &&
          (workerState.status === 'running' ||
            workerState.status === 'paused' ||
            workerState.status === 'paused_auth')
        ) {
          return {
            ok: false,
            error: 'Cancele a fila em andamento deste produto antes de excluí-lo.',
          };
        }
        const deleted = await deleteProduct(preferences.getSettings().rootFolder, slug);
        return { ok: true, data: deleted };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    }
  );

  ipcMain.handle('products:resolvePath', (_event, slug: string, relativePath: string) => {
    const rootFolder = preferences.getSettings().rootFolder;
    const trimmed = typeof relativePath === 'string' ? relativePath.trim() : '';
    if (trimmed === '' || trimmed === '.') {
      // Reuse workspace slug validation and return the product directory safely.
      return path.dirname(resolveProjectFilePath(rootFolder, slug, 'project.json'));
    }
    return resolveProjectFilePath(rootFolder, slug, trimmed);
  });

  ipcMain.handle(
    'products:previewImagePrompt',
    async (
      _event,
      input: {
        category: string;
        color: string;
        take: TakeType;
        fabricNotes: string;
        extraInstructions: string;
        settingDescription?: string;
        retryInstruction?: string;
      }
    ) => {
      const baseModel = await getBaseModel(preferences.getSettings().rootFolder);
      return generateImagePrompt({
        ...input,
        settingDescription: input.settingDescription || baseModel.defaultSetting,
        skinTone: baseModel.skinTone,
        bodyBuild: baseModel.bodyBuild,
      });
    }
  );

  // ---- Job Operations & Manual QA ----
  ipcMain.handle(
    'jobs:updatePrompt',
    async (_event, slug: string, jobId: string, prompt: string): Promise<ProductProject> => {
      const rootFolder = preferences.getSettings().rootFolder;
      const project = await getProduct(rootFolder, slug);
      if (!project) throw new Error(`Produto não encontrado: "${slug}".`);

      const job = project.jobs.find((item) => item.id === jobId);
      if (!job) throw new Error(`Job não encontrado: "${jobId}".`);

      job.prompt = prompt;
      job.updatedAt = new Date().toISOString();

      const saved = await saveProduct(rootFolder, project);
      sendToRenderer('project:updated', saved);
      return saved;
    }
  );

  ipcMain.handle(
    'jobs:uploadManualFrame',
    async (_event, slug: string, jobId: string, sourcePath: string): Promise<ProductProject> => {
      const rootFolder = preferences.getSettings().rootFolder;
      const result = await saveManualFrame(rootFolder, slug, jobId, sourcePath);
      const project = result.project;
      const job = project.jobs.find((item) => item.id === jobId);

      if (job) {
        const now = new Date().toISOString();
        job.status = 'manual_review';
        job.attempts.push({
          attempt: job.attempt,
          prompt: job.prompt,
          retryInstruction: job.retryInstruction,
          generatedFramePath: result.frameRelativePath,
          startedAt: now,
          finishedAt: now,
        });
        job.updatedAt = now;
        const saved = await saveProduct(rootFolder, project);
        sendToRenderer('project:updated', saved);
        return saved;
      }

      sendToRenderer('project:updated', project);
      return project;
    }
  );

  ipcMain.handle(
    'jobs:runQa',
    async (_event, slug: string, jobId: string): Promise<IpcResult<ProductProject>> => {
      const settings = preferences.getSettings();
      const rootFolder = settings.rootFolder;
      const useAntigravity = settings.qaProvider === 'antigravity_cli';
      const apiKey = useAntigravity ? null : preferences.getGeminiApiKey();

      if (!useAntigravity && !apiKey) {
        return {
          ok: false,
          error:
            'Chave da API Gemini não configurada. Adicione sua chave em Configurações ou alterne o provedor de QA para Antigravity CLI.',
        };
      }

      const project = await getProduct(rootFolder, slug);
      if (!project) {
        return { ok: false, error: `Produto não encontrado: "${slug}".` };
      }

      const job = project.jobs.find((item) => item.id === jobId);
      if (!job) {
        return { ok: false, error: `Job não encontrado: "${jobId}".` };
      }

      if (!job.generatedFramePath) {
        return { ok: false, error: 'Este job ainda não possui um frame gerado para avaliar.' };
      }

      if (!job.realPhotoPath) {
        return { ok: false, error: 'Este job não possui foto real de referência para comparação.' };
      }

      let realPhotoAbs: string;
      let frameAbs: string;
      try {
        realPhotoAbs = resolveProjectFilePath(rootFolder, slug, job.realPhotoPath);
        frameAbs = resolveProjectFilePath(rootFolder, slug, job.generatedFramePath);
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }

      const previousStatus = job.status;
      job.status = 'qa_running';
      job.lastError = undefined;
      job.updatedAt = new Date().toISOString();
      const runningProject = await saveProduct(rootFolder, project);
      sendToRenderer('project:updated', runningProject);

      try {
        const qaResult = useAntigravity
          ? await inspectFrameWithAntigravity({
              executablePath: settings.agyExecutablePath,
              model: settings.agyModel,
              realPhotoPath: realPhotoAbs,
              generatedFramePath: frameAbs,
              expectedColor: job.color,
              category: project.category,
              take: job.take,
              fabricNotes: project.fabricNotes,
              extraInstructions: project.extraInstructions,
            })
          : await inspectFrameWithGemini({
              apiKey: apiKey!,
              model: settings.geminiModel,
              realPhotoPath: realPhotoAbs,
              generatedFramePath: frameAbs,
              expectedColor: job.color,
              category: project.category,
              take: job.take,
              fabricNotes: project.fabricNotes,
              extraInstructions: project.extraInstructions,
            });

        const latestProject = (await getProduct(rootFolder, slug)) ?? runningProject;
        const latestJob = latestProject.jobs.find((item) => item.id === jobId);
        if (!latestJob) {
          return { ok: false, error: `Job não encontrado: "${jobId}".` };
        }

        latestJob.qaResult = qaResult;
        latestJob.manualOverride = undefined;
        latestJob.lastError = undefined;
        latestJob.status = qaResult.status === 'approved' ? 'approved' : 'manual_review';
        if (qaResult.retry_instruction.trim().length > 0) {
          latestJob.retryInstruction = qaResult.retry_instruction.trim();
        }
        if (latestJob.attempts.length > 0) {
          const lastAttempt = latestJob.attempts[latestJob.attempts.length - 1];
          if (lastAttempt.generatedFramePath === latestJob.generatedFramePath) {
            lastAttempt.qaResult = qaResult;
          }
        }
        latestJob.updatedAt = new Date().toISOString();

        const saved = await saveProduct(rootFolder, latestProject);
        sendToRenderer('project:updated', saved);
        return { ok: true, data: saved };
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        const latestProject = (await getProduct(rootFolder, slug)) ?? runningProject;
        const latestJob = latestProject.jobs.find((item) => item.id === jobId);
        if (latestJob) {
          latestJob.status = previousStatus === 'qa_running' ? 'manual_review' : previousStatus;
          latestJob.lastError = `Erro no QA (${useAntigravity ? 'Antigravity CLI' : 'Gemini'}): ${errMsg}`;
          latestJob.updatedAt = new Date().toISOString();
          const saved = await saveProduct(rootFolder, latestProject);
          sendToRenderer('project:updated', saved);
        }
        return { ok: false, error: errMsg };
      }
    }
  );

  ipcMain.handle(
    'jobs:setManualStatus',
    async (
      _event,
      slug: string,
      jobId: string,
      status: 'approved' | 'manual_review' | 'pending' | 'cancelled'
    ): Promise<ProductProject> => {
      const rootFolder = preferences.getSettings().rootFolder;
      const project = await getProduct(rootFolder, slug);
      if (!project) throw new Error(`Produto não encontrado: "${slug}".`);

      const job = project.jobs.find((item) => item.id === jobId);
      if (!job) throw new Error(`Job não encontrado: "${jobId}".`);

      job.status = status;
      job.manualOverride =
        status === 'approved' ? 'approved' : status === 'manual_review' ? 'rejected' : undefined;
      if (status === 'approved' || status === 'pending') {
        job.lastError = undefined;
      }
      job.updatedAt = new Date().toISOString();

      const saved = await saveProduct(rootFolder, project);
      sendToRenderer('project:updated', saved);
      return saved;
    }
  );

  ipcMain.handle(
    'jobs:retry',
    async (
      _event,
      slug: string,
      jobId: string,
      options?: { retryInstruction?: string; resetAttempts?: boolean }
    ): Promise<ProductProject> => {
      const rootFolder = preferences.getSettings().rootFolder;
      const project = await getProduct(rootFolder, slug);
      if (!project) throw new Error(`Produto não encontrado: "${slug}".`);

      const job = project.jobs.find((item) => item.id === jobId);
      if (!job) throw new Error(`Job não encontrado: "${jobId}".`);

      const baseModel = await getBaseModel(rootFolder);
      if (options?.resetAttempts) {
        job.attempt = 0;
      }

      const instruction =
        options?.retryInstruction !== undefined
          ? options.retryInstruction.trim()
          : (job.qaResult?.retry_instruction ?? job.retryInstruction ?? '').trim();

      job.retryInstruction = instruction.length > 0 ? instruction : undefined;
      job.prompt = generateImagePrompt({
        category: project.category,
        color: job.color,
        take: job.take,
        fabricNotes: project.fabricNotes,
        extraInstructions: project.extraInstructions,
        settingDescription: project.settingDescription,
        retryInstruction: job.retryInstruction,
        skinTone: baseModel.skinTone,
        bodyBuild: baseModel.bodyBuild,
      });
      job.status = 'pending';
      job.manualOverride = undefined;
      job.lastError = undefined;
      job.updatedAt = new Date().toISOString();

      const saved = await saveProduct(rootFolder, project);
      sendToRenderer('project:updated', saved);
      return saved;
    }
  );

  ipcMain.handle(
    'jobs:updateVideoConfig',
    async (
      _event,
      slug: string,
      jobId: string,
      patch: {
        videoPreset?: VideoPreset;
        videoDuration?: VideoDuration;
        videoCustomAction?: string;
      }
    ): Promise<ProductProject> => {
      const rootFolder = preferences.getSettings().rootFolder;
      const project = await getProduct(rootFolder, slug);
      if (!project) throw new Error(`Produto não encontrado: "${slug}".`);

      const job = project.jobs.find((item) => item.id === jobId);
      if (!job) throw new Error(`Job não encontrado: "${jobId}".`);

      if (patch.videoPreset !== undefined) {
        job.videoPreset = patch.videoPreset;
      }
      if (patch.videoDuration !== undefined) {
        job.videoDuration = patch.videoDuration === 8 ? 8 : 6;
      }
      if (patch.videoCustomAction !== undefined) {
        job.videoCustomAction = patch.videoCustomAction;
      }

      job.videoPrompt = generateVideoPrompt({
        category: project.category,
        color: job.color,
        take: job.take,
        preset: job.videoPreset,
        duration: job.videoDuration,
        customAction: job.videoCustomAction,
        fabricNotes: project.fabricNotes,
      });
      job.updatedAt = new Date().toISOString();

      const saved = await saveProduct(rootFolder, project);
      sendToRenderer('project:updated', saved);
      return saved;
    }
  );

  ipcMain.handle(
    'jobs:exportVideoPrompts',
    async (_event, slug: string): Promise<SaveTextResult> => {
      const rootFolder = preferences.getSettings().rootFolder;
      const { filePath } = await exportVideoPromptsTxt(rootFolder, slug);
      return { saved: true, filePath };
    }
  );

  ipcMain.handle(
    'jobs:clearQueue',
    async (
      _event,
      slug: string,
      mode: 'all' | 'failed_and_cancelled' = 'all'
    ): Promise<IpcResult<ProductProject>> => {
      try {
        const workerState = flowWorker.getState();
        if (
          workerState.activeProjectSlug === slug &&
          (workerState.status === 'running' ||
            workerState.status === 'paused' ||
            workerState.status === 'paused_auth' ||
            workerState.status === 'stopping')
        ) {
          return {
            ok: false,
            error: 'Cancele ou aguarde a fila em execução antes de limpar os jobs.',
          };
        }

        const rootFolder = preferences.getSettings().rootFolder;
        const project = await getProduct(rootFolder, slug);
        if (!project) {
          return { ok: false, error: `Produto não encontrado: "${slug}".` };
        }

        project.jobs =
          mode === 'failed_and_cancelled'
            ? project.jobs.filter((job) => job.status !== 'failed' && job.status !== 'cancelled')
            : [];
        project.updatedAt = new Date().toISOString();

        const saved = await saveProduct(rootFolder, project);
        sendToRenderer('project:updated', saved);
        return { ok: true, data: saved };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    }
  );

  // ---- Flow Worker Control ----
  ipcMain.handle('worker:getState', () => flowWorker.getState());
  ipcMain.handle('worker:connectBrowser', () => flowWorker.connectBrowser());
  ipcMain.handle('worker:toggleVisibility', () => flowWorker.toggleVisibility());
  ipcMain.handle('worker:closeBrowser', () => flowWorker.closeBrowser());
  ipcMain.handle('worker:startQueue', (_event, slug: string, jobIds?: string[]) =>
    flowWorker.startQueue(slug, jobIds)
  );
  ipcMain.handle('worker:pauseQueue', () => flowWorker.pause());
  ipcMain.handle('worker:resumeQueue', () => flowWorker.resume());
  ipcMain.handle('worker:cancelQueue', () => flowWorker.cancel());
  ipcMain.handle('worker:clearLogs', () => flowWorker.clearLogs());

  // ---- Auto-Updater ----
  ipcMain.handle('updater:getState', () => appUpdater.getState());
  ipcMain.handle('updater:check', () => appUpdater.checkForUpdates());
  ipcMain.handle('updater:download', () => appUpdater.downloadUpdate());
  ipcMain.handle('updater:install', () => {
    appUpdater.installUpdate();
  });

  // ---- Format Extractor & Blueprint Library (_FORMATOS/) ----
  ipcMain.handle('formats:list', async () => {
    const rootFolder = preferences.getSettings().rootFolder;
    await ensureFormatsLibrary(rootFolder);
    return listFormats(rootFolder);
  });

  ipcMain.handle('formats:get', async (_event, slug: string) => {
    const rootFolder = preferences.getSettings().rootFolder;
    return getFormat(rootFolder, slug);
  });

  ipcMain.handle(
    'formats:save',
    async (_event, blueprint: VideoFormatBlueprint): Promise<IpcResult<VideoFormatBlueprint>> => {
      try {
        const rootFolder = preferences.getSettings().rootFolder;
        const saved = await saveFormat(rootFolder, blueprint);
        return { ok: true, data: saved };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    }
  );

  ipcMain.handle(
    'formats:delete',
    async (_event, slug: string): Promise<IpcResult<boolean>> => {
      try {
        const rootFolder = preferences.getSettings().rootFolder;
        const deleted = await deleteFormat(rootFolder, slug);
        return { ok: true, data: deleted };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    }
  );

  ipcMain.handle(
    'formats:extract',
    async (_event, videoPath: string, customName?: string): Promise<IpcResult<VideoFormatBlueprint>> => {
      try {
        const settings = preferences.getSettings();
        const extracted = await extractFormatFromVideo({
          rootFolder: settings.rootFolder,
          videoPath,
          customName,
          agyExecutablePath: settings.agyExecutablePath,
          agyModel: settings.agyModel,
          onProgress: (progress) => sendToRenderer('formats:extractProgress', progress),
        });
        return { ok: true, data: extracted };
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        sendToRenderer('formats:extractProgress', {
          stage: 'error',
          message: msg,
          percent: 0,
        });
        return { ok: false, error: msg };
      }
    }
  );

  ipcMain.handle(
    'formats:saveFrame',
    async (_event, slug: string, sceneId: string): Promise<SaveTextResult> => {
      const rootFolder = preferences.getSettings().rootFolder;
      const blueprint = await getFormat(rootFolder, slug);
      if (!blueprint) {
        throw new Error(`Formato não encontrado: "${slug}".`);
      }
      const scene = blueprint.scenes.find((s) => s.id === sceneId);
      if (!scene || !scene.sampleFrameAbsolutePath) {
        throw new Error('Esta cena não possui imagem de frame salva.');
      }
      const resolvedSrc = path.resolve(scene.sampleFrameAbsolutePath);
      if (!isPathInsideWorkspace(rootFolder, resolvedSrc)) {
        throw new Error('Acesso negado: caminho do frame fora do workspace.');
      }

      const ext = path.extname(resolvedSrc).toLowerCase() || '.png';
      const defaultName = `${blueprint.slug}-cena-${String(scene.order).padStart(2, '0')}${ext}`;
      const win = BrowserWindow.getFocusedWindow() ?? mainWindow;
      const saveOpts: Electron.SaveDialogOptions = {
        title: `Salvar frame — Cena ${scene.order}: ${scene.title}`,
        defaultPath: path.join(app.getPath('downloads'), defaultName),
        filters: [{ name: 'Imagem', extensions: [ext.replace(/^\./, ''), 'png', 'jpg', 'webp'] }],
      };
      const dialogResult = win
        ? await dialog.showSaveDialog(win, saveOpts)
        : await dialog.showSaveDialog(saveOpts);

      if (dialogResult.canceled || !dialogResult.filePath) {
        return { saved: false };
      }

      await fs.copyFile(resolvedSrc, dialogResult.filePath);
      return { saved: true, filePath: dialogResult.filePath };
    }
  );

  ipcMain.handle(
    'formats:exportAllFrames',
    async (
      _event,
      slug: string
    ): Promise<IpcResult<{ saved: boolean; count: number; folderPath?: string }>> => {
      try {
        const rootFolder = preferences.getSettings().rootFolder;
        const blueprint = await getFormat(rootFolder, slug);
        if (!blueprint) {
          return { ok: false, error: `Formato não encontrado: "${slug}".` };
        }
        const scenesWithFrames = blueprint.scenes
          .slice()
          .sort((a, b) => a.order - b.order)
          .filter((s) => Boolean(s.sampleFrameAbsolutePath));

        if (scenesWithFrames.length === 0) {
          return { ok: false, error: 'Este formato não possui imagens de frame salvas.' };
        }

        const win = BrowserWindow.getFocusedWindow() ?? mainWindow;
        const pickOpts: Electron.OpenDialogOptions = {
          title: `Escolher pasta para baixar ${scenesWithFrames.length} frame(s)`,
          defaultPath: app.getPath('downloads'),
          properties: ['openDirectory', 'createDirectory'],
        };
        const picked = win
          ? await dialog.showOpenDialog(win, pickOpts)
          : await dialog.showOpenDialog(pickOpts);

        if (picked.canceled || picked.filePaths.length === 0) {
          return { ok: true, data: { saved: false, count: 0 } };
        }

        const destDir = picked.filePaths[0];
        let count = 0;
        for (const scene of scenesWithFrames) {
          const src = path.resolve(scene.sampleFrameAbsolutePath!);
          if (!isPathInsideWorkspace(rootFolder, src)) continue;
          const ext = path.extname(src).toLowerCase() || '.png';
          const destName = `${blueprint.slug}-cena-${String(scene.order).padStart(2, '0')}${ext}`;
          await fs.copyFile(src, path.join(destDir, destName));
          count += 1;
        }

        return { ok: true, data: { saved: count > 0, count, folderPath: destDir } };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    }
  );

  // ---- Auto-Editor (FFmpeg) ----
  ipcMain.handle('editor:checkTools', () => checkMediaTools());

  ipcMain.handle('editor:probeVideo', async (_event, filePath: string) => {
    try {
      const info = await probeMedia(filePath);
      return { ok: true, data: info };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle('editor:render', async (_event, request: AutoEditorRenderRequest) => {
    try {
      const rootFolder = preferences.getSettings().rootFolder;
      const result = await renderAutoEditorVideo({
        request,
        rootFolder,
        onProgress: (progress) => sendToRenderer('editor:renderProgress', progress),
      });
      return { ok: true, data: result };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      sendToRenderer('editor:renderProgress', {
        stage: 'error',
        message: msg,
        percent: 0,
      });
      return { ok: false, error: msg };
    }
  });
}

app.whenReady().then(async () => {
  preferences = createPreferencesManager();
  await ensureWorkspaceLayout(preferences.getSettings().rootFolder);
  await ensureFormatsLibrary(preferences.getSettings().rootFolder).catch(() => {});

  flowWorker = new FlowWorker({
    preferences,
    onStateChange: (state) => sendToRenderer('worker:state', state),
    onProjectUpdated: (project) => sendToRenderer('project:updated', project),
    onNotify: (title, body) => showDesktopNotification(title, body),
  });

  appUpdater = createAppUpdater({
    onStateChange: (state) => sendToRenderer('updater:state', state),
  });

  registerStudioMediaProtocol();
  registerIpcHandlers();
  createMainWindow();

  if (app.isPackaged && preferences.getSettings().autoCheckUpdates) {
    void appUpdater.checkForUpdates();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', (event) => {
  if (isDisposingForQuit || !flowWorker) return;
  event.preventDefault();
  isDisposingForQuit = true;
  void flowWorker
    .dispose()
    .catch(() => {})
    .finally(() => {
      app.quit();
    });
});
