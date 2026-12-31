// ============================================================
// TikTok Shop Studio — Shared Type Contracts (Single Source of Truth)
// ============================================================

export type ModelAngle = 'frente' | 'perfil' | 'costas';

export const MODEL_ANGLES: readonly ModelAngle[] = ['frente', 'perfil', 'costas'] as const;

export const MODEL_ANGLE_LABELS: Record<ModelAngle, string> = {
  frente: 'Frente',
  perfil: 'Perfil',
  costas: 'Costas',
};

export interface BaseModelAsset {
  angle: ModelAngle;
  filename: string; // e.g. frente.png
  relativePath: string; // e.g. _BASE_MODELO/frente.png
  absolutePath: string;
  updatedAt: string;
}

export interface BaseModelMetadata {
  name: string;
  notes: string;
  skinTone?: string;
  bodyBuild?: string;
  defaultSetting?: string;
  updatedAt: string;
  angles: Partial<Record<ModelAngle, BaseModelAsset>>;
}

// ============================================================
// Products, Takes & Jobs
// ============================================================

export type TakeType =
  | 'unboxing'
  | 'frente'
  | 'perfil'
  | 'costas'
  | 'detalhe_cos_bolso';

export const TAKE_TYPES: readonly TakeType[] = [
  'unboxing',
  'frente',
  'perfil',
  'costas',
  'detalhe_cos_bolso',
] as const;

export const TAKE_LABELS: Record<TakeType, string> = {
  unboxing: 'Unboxing / Zip-lock',
  frente: 'Frente',
  perfil: 'Perfil',
  costas: 'Costas',
  detalhe_cos_bolso: 'Detalhe de Cós / Bolso',
};

export const TAKE_TO_MODEL_ANGLE: Record<TakeType, ModelAngle> = {
  unboxing: 'frente',
  frente: 'frente',
  perfil: 'perfil',
  costas: 'costas',
  detalhe_cos_bolso: 'frente',
};

export type VideoPreset =
  | 'unboxing_saquinho'
  | 'frente_cos_bolso'
  | 'giro_perfil_frente'
  | 'costas_34'
  | 'custom';

export const VIDEO_PRESETS: readonly VideoPreset[] = [
  'unboxing_saquinho',
  'frente_cos_bolso',
  'giro_perfil_frente',
  'costas_34',
  'custom',
] as const;

export const VIDEO_PRESET_LABELS: Record<VideoPreset, string> = {
  unboxing_saquinho: 'Unboxing / Saquinho',
  frente_cos_bolso: 'Frente + Cós/Bolso',
  giro_perfil_frente: 'Giro Perfil → Frente',
  costas_34: 'Costas → 3/4',
  custom: 'Customizado',
};

export const TAKE_DEFAULT_VIDEO_PRESET: Record<TakeType, VideoPreset> = {
  unboxing: 'unboxing_saquinho',
  frente: 'frente_cos_bolso',
  perfil: 'giro_perfil_frente',
  costas: 'costas_34',
  detalhe_cos_bolso: 'frente_cos_bolso',
};

export type VideoDuration = 6 | 8;

// ============================================================
// Gemini Vision QA Contract
// ============================================================

export type QaStatus = 'approved' | 'retry' | 'manual_review';

export interface QaChecks {
  color_match: boolean;
  fabric_and_fit: boolean;
  details_match: boolean;
  faceless_framing: boolean;
  hands_and_anatomy: boolean;
  no_text_or_artifacts: boolean;
}

export interface QaResult {
  status: QaStatus;
  score: number; // 0..100
  checks: QaChecks;
  issues: string[]; // Short Portuguese list
  retry_instruction: string; // Objective English adjustment if status === 'retry'
  model?: string;
  evaluatedAt: string;
}

// ============================================================
// Generation Queue Job
// ============================================================

export type JobStatus =
  | 'pending'
  | 'queued'
  | 'generating'
  | 'qa_running'
  | 'approved'
  | 'retry_scheduled'
  | 'manual_review'
  | 'failed'
  | 'cancelled';

export interface JobAttemptRecord {
  attempt: number;
  prompt: string;
  retryInstruction?: string;
  generatedFramePath?: string; // relative to project dir
  qaResult?: QaResult;
  error?: string;
  startedAt: string;
  finishedAt?: string;
}

export interface GenerationJob {
  id: string;
  projectSlug: string;
  color: string;
  colorSlug: string;
  take: TakeType;
  modelAngle: ModelAngle;
  realPhotoPath: string; // relative to project dir, e.g. 01_fotos_reais/...
  prompt: string;
  retryInstruction?: string;
  status: JobStatus;
  attempt: number;
  maxRetries: number;
  generatedFramePath?: string; // latest relative to project dir, e.g. 02_frames_gerados/vinho-frente-v1.png
  qaResult?: QaResult;
  manualOverride?: 'approved' | 'rejected';
  lastError?: string;
  attempts: JobAttemptRecord[];
  videoPreset: VideoPreset;
  videoDuration: VideoDuration;
  videoCustomAction: string;
  videoPrompt: string;
  updatedAt: string;
}

export interface ProductPhoto {
  id: string;
  filename: string;
  relativePath: string; // e.g. 01_fotos_reais/foto-1.jpg
  color?: string; // optional association with a color
  label?: string;
}

export interface ProductProject {
  schemaVersion: number;
  slug: string;
  name: string;
  category: string; // e.g. "calça legging", "vestido midi", "conjunto"
  fabricNotes: string;
  extraInstructions: string;
  settingDescription: string;
  colors: string[];
  takes: TakeType[];
  photos: ProductPhoto[];
  jobs: GenerationJob[];
  createdAt: string;
  updatedAt: string;
}

export interface ProductSummary {
  slug: string;
  name: string;
  category: string;
  colorsCount: number;
  takesCount: number;
  totalJobs: number;
  approvedJobs: number;
  manualReviewJobs: number;
  pendingJobs: number;
  updatedAt: string;
  thumbnailPath?: string; // absolute path
}

export interface CreateProductInput {
  name: string;
  category: string;
  fabricNotes: string;
  extraInstructions: string;
  settingDescription?: string;
  colors: string[];
  takes: TakeType[];
  photoSourcePaths: Array<{
    sourcePath: string;
    color?: string;
    label?: string;
  }>;
  maxRetries?: number;
}

// ============================================================
// Settings & Preferences
// ============================================================

export type QaProvider = 'antigravity_cli' | 'gemini_api';

export interface AppSettings {
  rootFolder: string;
  qaProvider: QaProvider;
  agyExecutablePath: string;
  agyModel: string;
  geminiModel: string;
  hasGeminiApiKey: boolean;
  maxRetries: number;
  defaultVideoDuration: VideoDuration;
  flowUrl: string;
  browserExecutablePath: string;
  selectorsFilePath: string;
  autoCheckUpdates: boolean;
  startBrowserMinimized: boolean;
}

export interface UpdateSettingsInput {
  rootFolder?: string;
  qaProvider?: QaProvider;
  agyExecutablePath?: string;
  agyModel?: string;
  geminiModel?: string;
  maxRetries?: number;
  defaultVideoDuration?: VideoDuration;
  flowUrl?: string;
  browserExecutablePath?: string;
  autoCheckUpdates?: boolean;
  startBrowserMinimized?: boolean;
}

// ============================================================
// Flow Worker & Browser Status
// ============================================================

export type FlowWorkerStatus =
  | 'idle'
  | 'running'
  | 'paused'
  | 'paused_auth'
  | 'stopping'
  | 'error';

export interface FlowWorkerLogEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error' | 'success';
  message: string;
  jobId?: string;
}

export interface FlowWorkerState {
  status: FlowWorkerStatus;
  browserOpen: boolean;
  browserVisible: boolean;
  activeProjectSlug: string | null;
  activeJobId: string | null;
  authMessage: string | null;
  lastError: string | null;
  logs: FlowWorkerLogEntry[];
}

// ============================================================
// Auto-Updater State
// ============================================================

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error'
  | 'dev-mode';

export interface UpdateState {
  status: UpdateStatus;
  currentVersion: string;
  availableVersion?: string;
  releaseNotes?: string;
  downloadPercent?: number;
  error?: string;
}

// ============================================================
// Electron Preload Bridge Contract (window.studioApi)
// ============================================================

export interface FileDialogResult {
  canceled: boolean;
  paths: string[];
}

export interface SaveTextResult {
  saved: boolean;
  filePath?: string;
}

export interface IpcResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface StudioApi {
  // App & Utility
  getAppVersion: () => Promise<string>;
  pickFolder: (title?: string) => Promise<string | null>;
  pickImages: (options?: { multiple?: boolean; title?: string }) => Promise<FileDialogResult>;
  openPath: (targetPath: string) => Promise<void>;
  copyToClipboard: (text: string) => Promise<void>;
  toMediaUrl: (absolutePath: string) => string;

  // Settings & Secrets
  getSettings: () => Promise<AppSettings>;
  updateSettings: (patch: UpdateSettingsInput) => Promise<AppSettings>;
  setGeminiApiKey: (apiKey: string) => Promise<{ ok: boolean; encrypted: boolean; error?: string }>;
  clearGeminiApiKey: () => Promise<AppSettings>;
  testGeminiConnection: () => Promise<{ ok: boolean; message: string }>;
  testAntigravityConnection: () => Promise<{
    ok: boolean;
    message: string;
    version?: string;
    executablePath?: string;
  }>;
  listAntigravityModels: () => Promise<Array<{ id: string; label: string }>>;
  readSelectorsConfig: () => Promise<{ path: string; content: string }>;
  saveSelectorsConfig: (content: string) => Promise<IpcResult<boolean>>;

  // Base Model (_BASE_MODELO)
  getBaseModel: () => Promise<BaseModelMetadata>;
  saveBaseModelImage: (angle: ModelAngle, sourcePath: string) => Promise<BaseModelMetadata>;
  removeBaseModelImage: (angle: ModelAngle) => Promise<BaseModelMetadata>;
  updateBaseModelMetadata: (patch: {
    name?: string;
    notes?: string;
    skinTone?: string;
    bodyBuild?: string;
    defaultSetting?: string;
  }) => Promise<BaseModelMetadata>;

  // Products
  listProducts: () => Promise<ProductSummary[]>;
  getProduct: (slug: string) => Promise<ProductProject | null>;
  createProduct: (input: CreateProductInput) => Promise<IpcResult<ProductProject>>;
  deleteProduct: (slug: string) => Promise<IpcResult<boolean>>;
  resolveProjectPath: (slug: string, relativePath: string) => Promise<string>;
  previewImagePrompt: (input: {
    category: string;
    color: string;
    take: TakeType;
    fabricNotes: string;
    extraInstructions: string;
    settingDescription?: string;
    retryInstruction?: string;
  }) => Promise<string>;

  // Job Operations & Manual QA
  updateJobPrompt: (slug: string, jobId: string, prompt: string) => Promise<ProductProject>;
  uploadManualFrame: (slug: string, jobId: string, sourcePath: string) => Promise<ProductProject>;
  runQaForJob: (slug: string, jobId: string) => Promise<IpcResult<ProductProject>>;
  setJobManualStatus: (
    slug: string,
    jobId: string,
    status: 'approved' | 'manual_review' | 'pending' | 'cancelled'
  ) => Promise<ProductProject>;
  retryJob: (
    slug: string,
    jobId: string,
    options?: { retryInstruction?: string; resetAttempts?: boolean }
  ) => Promise<ProductProject>;
  updateJobVideoConfig: (
    slug: string,
    jobId: string,
    patch: {
      videoPreset?: VideoPreset;
      videoDuration?: VideoDuration;
      videoCustomAction?: string;
    }
  ) => Promise<ProductProject>;
  exportVideoPrompts: (slug: string) => Promise<SaveTextResult>;

  // Flow Worker Control
  getFlowWorkerState: () => Promise<FlowWorkerState>;
  connectFlowBrowser: () => Promise<IpcResult<FlowWorkerState>>;
  toggleFlowBrowserVisibility: () => Promise<FlowWorkerState>;
  closeFlowBrowser: () => Promise<FlowWorkerState>;
  startQueue: (slug: string, jobIds?: string[]) => Promise<IpcResult<FlowWorkerState>>;
  pauseQueue: () => Promise<FlowWorkerState>;
  resumeQueue: () => Promise<FlowWorkerState>;
  cancelQueue: () => Promise<FlowWorkerState>;
  clearWorkerLogs: () => Promise<FlowWorkerState>;

  // Auto-Updater
  getUpdateState: () => Promise<UpdateState>;
  checkForUpdates: () => Promise<UpdateState>;
  downloadUpdate: () => Promise<UpdateState>;
  installUpdate: () => Promise<void>;

  // Events
  onWorkerStateChange: (cb: (state: FlowWorkerState) => void) => () => void;
  onProjectUpdated: (cb: (project: ProductProject) => void) => () => void;
  onUpdateStateChange: (cb: (state: UpdateState) => void) => () => void;
}

declare global {
  interface Window {
    studioApi: StudioApi;
  }
}
