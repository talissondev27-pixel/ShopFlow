import { app, safeStorage } from 'electron';
import ElectronStore from 'electron-store';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AppSettings,
  FlowImageModel,
  FlowOutputsPerPrompt,
  IpcResult,
  QaProvider,
  UpdateSettingsInput,
  VideoDuration,
} from '../../src/shared/types';

interface StoredPreferences {
  rootFolder: string;
  qaProvider: QaProvider;
  agyExecutablePath: string;
  agyModel: string;
  geminiModel: string;
  geminiApiKeyEncrypted: string;
  maxRetries: number;
  defaultVideoDuration: VideoDuration;
  flowUrl: string;
  flowImageModel: FlowImageModel;
  flowOutputsPerPrompt: FlowOutputsPerPrompt;
  browserExecutablePath: string;
  autoCheckUpdates: boolean;
  startBrowserMinimized: boolean;
}

export interface PreferencesManager {
  getSettings(): AppSettings;
  updateSettings(patch: UpdateSettingsInput): AppSettings;
  setGeminiApiKey(apiKey: string): { ok: boolean; encrypted: boolean; error?: string };
  getGeminiApiKey(): string | null;
  clearGeminiApiKey(): AppSettings;
  getFlowProfileDir(): string;
  getSelectorsFilePath(): string;
  readSelectorsConfig(): { path: string; content: string };
  saveSelectorsConfig(content: string): IpcResult<boolean>;
}

const DEFAULT_QA_PROVIDER: QaProvider = 'antigravity_cli';
const DEFAULT_AGY_MODEL = 'gemini-4-hydrogen-medium';
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const DEFAULT_FLOW_URL = 'https://flow.google.com/';
const DEFAULT_FLOW_IMAGE_MODEL: FlowImageModel = 'Nano Banana 2.1';
const DEFAULT_FLOW_OUTPUTS_PER_PROMPT: FlowOutputsPerPrompt = 1;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_VIDEO_DURATION: VideoDuration = 6;

function normalizeFlowOutputsPerPrompt(value: unknown): FlowOutputsPerPrompt {
  if (value === 2 || value === 4) return value;
  return DEFAULT_FLOW_OUTPUTS_PER_PROMPT;
}

function normalizeFlowImageModel(value: unknown): FlowImageModel {
  if (value === 'Nano Banana 3' || value === 'Nano Banana 2.1' || value === 'Nano Banana 2') {
    return value;
  }
  return DEFAULT_FLOW_IMAGE_MODEL;
}

function normalizeQaProvider(value: unknown): QaProvider {
  return value === 'gemini_api' ? 'gemini_api' : 'antigravity_cli';
}

// Under esbuild CJS bundling, CJS modules with default interop can land on `.default`.
const StoreCtor = ((ElectronStore as unknown as { default?: typeof ElectronStore }).default ??
  ElectronStore) as typeof ElectronStore;

function clampRetries(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_MAX_RETRIES;
  return Math.max(0, Math.min(5, Math.round(value)));
}

function normalizeDuration(value: unknown): VideoDuration {
  return value === 8 ? 8 : 6;
}

function validateHttpUrl(value: string): string {
  const trimmed = value.trim();
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('A URL do Google Flow deve começar com http:// ou https://');
  }
  return trimmed;
}

function atomicWriteTextSync(targetPath: string, content: string): void {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const tempPath = path.join(
    dir,
    `.${path.basename(targetPath)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`
  );

  let fd: number | undefined;
  try {
    fd = fs.openSync(tempPath, 'w');
    const buffer = Buffer.from(content, 'utf8');
    fs.writeFileSync(fd, buffer);
    fs.fsyncSync(fd);
  } catch (error) {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore close error while cleaning up failed write.
      }
      fd = undefined;
    }
    try {
      fs.unlinkSync(tempPath);
    } catch {
      // Ignore cleanup error if temp file was not created.
    }
    throw error;
  } finally {
    if (fd !== undefined) {
      fs.closeSync(fd);
    }
  }

  try {
    fs.renameSync(tempPath, targetPath);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EPERM' || code === 'EEXIST' || code === 'EBUSY') {
      try {
        fs.unlinkSync(targetPath);
      } catch (unlinkErr) {
        if ((unlinkErr as NodeJS.ErrnoException).code !== 'ENOENT') {
          try {
            fs.unlinkSync(tempPath);
          } catch {
            // Ignore temp cleanup error.
          }
          throw error;
        }
      }
      fs.renameSync(tempPath, targetPath);
      return;
    }
    try {
      fs.unlinkSync(tempPath);
    } catch {
      // Ignore temp cleanup error.
    }
    throw error;
  }
}

export function createPreferencesManager(): PreferencesManager {
  const defaultRootFolder = path.join(app.getPath('documents'), 'TikTokShopStudio');

  const store = new StoreCtor<StoredPreferences>({
    name: 'preferences',
    defaults: {
      rootFolder: defaultRootFolder,
      qaProvider: DEFAULT_QA_PROVIDER,
      agyExecutablePath: '',
      agyModel: DEFAULT_AGY_MODEL,
      geminiModel: DEFAULT_GEMINI_MODEL,
      geminiApiKeyEncrypted: '',
      maxRetries: DEFAULT_MAX_RETRIES,
      defaultVideoDuration: DEFAULT_VIDEO_DURATION,
      flowUrl: DEFAULT_FLOW_URL,
      flowImageModel: DEFAULT_FLOW_IMAGE_MODEL,
      flowOutputsPerPrompt: DEFAULT_FLOW_OUTPUTS_PER_PROMPT,
      browserExecutablePath: '',
      autoCheckUpdates: true,
      startBrowserMinimized: true,
    },
  });

  function getUserSelectorsFilePath(): string {
    return path.join(app.getPath('userData'), 'flow-selectors.json');
  }

  function getBundledSelectorsFilePath(): string {
    return app.isPackaged
      ? path.join(process.resourcesPath, 'config', 'flow-selectors.json')
      : path.join(app.getAppPath(), 'config', 'flow-selectors.json');
  }

  function getSelectorsFilePath(): string {
    const userPath = getUserSelectorsFilePath();
    if (fs.existsSync(userPath)) {
      return userPath;
    }
    return getBundledSelectorsFilePath();
  }

  function getFlowProfileDir(): string {
    return path.join(app.getPath('userData'), 'flow-profile');
  }

  function getGeminiApiKey(): string | null {
    const encoded = store.get('geminiApiKeyEncrypted');
    if (typeof encoded !== 'string' || encoded.trim().length === 0) {
      return null;
    }
    if (!safeStorage.isEncryptionAvailable()) {
      return null;
    }
    try {
      const cipherBuffer = Buffer.from(encoded, 'base64');
      if (cipherBuffer.length === 0) return null;
      const decrypted = safeStorage.decryptString(cipherBuffer).trim();
      return decrypted.length > 0 ? decrypted : null;
    } catch {
      return null;
    }
  }

  function getSettings(): AppSettings {
    const rawRoot = store.get('rootFolder');
    const rootFolder =
      typeof rawRoot === 'string' && rawRoot.trim().length > 0
        ? path.resolve(rawRoot.trim())
        : defaultRootFolder;

    const rawModel = store.get('geminiModel');
    const geminiModel =
      typeof rawModel === 'string' && rawModel.trim().length > 0
        ? rawModel.trim()
        : DEFAULT_GEMINI_MODEL;

    const rawFlowUrl = store.get('flowUrl');
    const flowUrl =
      typeof rawFlowUrl === 'string' && rawFlowUrl.trim().length > 0
        ? rawFlowUrl.trim()
        : DEFAULT_FLOW_URL;

    const rawAgyModel = store.get('agyModel');
    const agyModel =
      typeof rawAgyModel === 'string' && rawAgyModel.trim().length > 0
        ? rawAgyModel.trim()
        : DEFAULT_AGY_MODEL;

    const rawAgyExec = store.get('agyExecutablePath');

    const rawBrowserPath = store.get('browserExecutablePath');

    return {
      rootFolder,
      qaProvider: normalizeQaProvider(store.get('qaProvider')),
      agyExecutablePath: typeof rawAgyExec === 'string' ? rawAgyExec.trim() : '',
      agyModel,
      geminiModel,
      hasGeminiApiKey: getGeminiApiKey() !== null,
      maxRetries: clampRetries(store.get('maxRetries')),
      defaultVideoDuration: normalizeDuration(store.get('defaultVideoDuration')),
      flowUrl,
      flowImageModel: normalizeFlowImageModel(store.get('flowImageModel')),
      flowOutputsPerPrompt: normalizeFlowOutputsPerPrompt(store.get('flowOutputsPerPrompt')),
      browserExecutablePath: typeof rawBrowserPath === 'string' ? rawBrowserPath.trim() : '',
      selectorsFilePath: getSelectorsFilePath(),
      autoCheckUpdates: Boolean(store.get('autoCheckUpdates')),
      startBrowserMinimized: Boolean(store.get('startBrowserMinimized')),
    };
  }

  function updateSettings(patch: UpdateSettingsInput): AppSettings {
    if (typeof patch.rootFolder === 'string') {
      const trimmed = patch.rootFolder.trim();
      if (trimmed.length > 0) {
        store.set('rootFolder', path.resolve(trimmed));
      }
    }

    if (patch.qaProvider !== undefined) {
      store.set('qaProvider', normalizeQaProvider(patch.qaProvider));
    }

    if (typeof patch.agyExecutablePath === 'string') {
      store.set('agyExecutablePath', patch.agyExecutablePath.trim());
    }

    if (typeof patch.agyModel === 'string') {
      const trimmed = patch.agyModel.trim();
      if (trimmed.length > 0) {
        store.set('agyModel', trimmed);
      }
    }

    if (typeof patch.geminiModel === 'string') {
      const trimmed = patch.geminiModel.trim();
      if (trimmed.length > 0) {
        store.set('geminiModel', trimmed);
      }
    }

    if (typeof patch.maxRetries === 'number') {
      store.set('maxRetries', clampRetries(patch.maxRetries));
    }

    if (patch.defaultVideoDuration !== undefined) {
      store.set('defaultVideoDuration', normalizeDuration(patch.defaultVideoDuration));
    }

    if (typeof patch.flowUrl === 'string') {
      store.set('flowUrl', validateHttpUrl(patch.flowUrl));
    }

    if (patch.flowImageModel !== undefined) {
      store.set('flowImageModel', normalizeFlowImageModel(patch.flowImageModel));
    }

    if (patch.flowOutputsPerPrompt !== undefined) {
      store.set(
        'flowOutputsPerPrompt',
        normalizeFlowOutputsPerPrompt(patch.flowOutputsPerPrompt)
      );
    }

    if (typeof patch.browserExecutablePath === 'string') {
      store.set('browserExecutablePath', patch.browserExecutablePath.trim());
    }

    if (typeof patch.autoCheckUpdates === 'boolean') {
      store.set('autoCheckUpdates', patch.autoCheckUpdates);
    }

    if (typeof patch.startBrowserMinimized === 'boolean') {
      store.set('startBrowserMinimized', patch.startBrowserMinimized);
    }

    return getSettings();
  }

  function setGeminiApiKey(apiKey: string): { ok: boolean; encrypted: boolean; error?: string } {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      return {
        ok: false,
        encrypted: false,
        error: 'Informe uma chave da API Gemini válida.',
      };
    }

    if (!safeStorage.isEncryptionAvailable()) {
      return {
        ok: false,
        encrypted: false,
        error:
          'Criptografia do sistema (safeStorage) indisponível. Por segurança, a chave não foi armazenada em texto puro.',
      };
    }

    try {
      const encryptedBuffer = safeStorage.encryptString(trimmed);
      store.set('geminiApiKeyEncrypted', encryptedBuffer.toString('base64'));
      return { ok: true, encrypted: true };
    } catch (error) {
      return {
        ok: false,
        encrypted: false,
        error: `Falha ao criptografar chave com safeStorage: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  function clearGeminiApiKey(): AppSettings {
    store.set('geminiApiKeyEncrypted', '');
    return getSettings();
  }

  function readSelectorsConfig(): { path: string; content: string } {
    const filePath = getSelectorsFilePath();
    if (!fs.existsSync(filePath)) {
      return { path: filePath, content: '{}\n' };
    }
    const raw = fs.readFileSync(filePath, 'utf8').replace(/\r?\n/g, '\n');
    return { path: filePath, content: raw };
  }

  function saveSelectorsConfig(content: string): IpcResult<boolean> {
    const normalized = content.replace(/^\uFEFF/, '').replace(/\r?\n/g, '\n');
    let parsed: unknown;
    try {
      parsed = JSON.parse(normalized);
    } catch (error) {
      return {
        ok: false,
        error: `JSON inválido: ${error instanceof Error ? error.message : String(error)}`,
      };
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        ok: false,
        error: 'O arquivo flow-selectors.json deve conter um objeto JSON na raiz.',
      };
    }

    const userPath = getUserSelectorsFilePath();
    const output = normalized.endsWith('\n') ? normalized : `${normalized}\n`;

    try {
      atomicWriteTextSync(userPath, output);
      return { ok: true, data: true };
    } catch (error) {
      return {
        ok: false,
        error: `Falha ao salvar flow-selectors.json: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  return {
    getSettings,
    updateSettings,
    setGeminiApiKey,
    getGeminiApiKey,
    clearGeminiApiKey,
    getFlowProfileDir,
    getSelectorsFilePath,
    readSelectorsConfig,
    saveSelectorsConfig,
  };
}
