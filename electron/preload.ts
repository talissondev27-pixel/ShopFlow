import { contextBridge, ipcRenderer } from 'electron';
import type { IpcRendererEvent } from 'electron';
import type {
  AutoEditorProgress,
  ExtractFormatProgress,
  FlowWorkerState,
  ProductProject,
  StudioApi,
  UpdateState,
} from '../src/shared/types';

const studioApi: StudioApi = {
  // App & Utility
  getAppVersion: () => ipcRenderer.invoke('app:getVersion'),
  pickFolder: (title) => ipcRenderer.invoke('dialog:pickFolder', title),
  pickImages: (options) => ipcRenderer.invoke('dialog:pickImages', options),
  pickVideos: (options) => ipcRenderer.invoke('dialog:pickVideos', options),
  pickAudio: (options) => ipcRenderer.invoke('dialog:pickAudio', options),
  openPath: (targetPath) => ipcRenderer.invoke('shell:openPath', targetPath),
  copyToClipboard: (text) => ipcRenderer.invoke('clipboard:writeText', text),
  toMediaUrl: (absolutePath: string) => {
    if (!absolutePath) return '';
    return `studio-media://file?path=${encodeURIComponent(absolutePath)}`;
  },

  // Settings & Secrets
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  setGeminiApiKey: (apiKey) => ipcRenderer.invoke('settings:setGeminiApiKey', apiKey),
  clearGeminiApiKey: () => ipcRenderer.invoke('settings:clearGeminiApiKey'),
  testGeminiConnection: () => ipcRenderer.invoke('settings:testGeminiConnection'),
  testAntigravityConnection: () => ipcRenderer.invoke('settings:testAntigravityConnection'),
  listAntigravityModels: () => ipcRenderer.invoke('settings:listAntigravityModels'),
  readSelectorsConfig: () => ipcRenderer.invoke('settings:readSelectorsConfig'),
  saveSelectorsConfig: (content) => ipcRenderer.invoke('settings:saveSelectorsConfig', content),

  // Base Model (_BASE_MODELO)
  getBaseModel: () => ipcRenderer.invoke('baseModel:get'),
  saveBaseModelImage: (angle, sourcePath) =>
    ipcRenderer.invoke('baseModel:saveImage', angle, sourcePath),
  removeBaseModelImage: (angle) => ipcRenderer.invoke('baseModel:removeImage', angle),
  updateBaseModelMetadata: (patch) => ipcRenderer.invoke('baseModel:updateMetadata', patch),

  // Products
  listProducts: () => ipcRenderer.invoke('products:list'),
  getProduct: (slug) => ipcRenderer.invoke('products:get', slug),
  createProduct: (input) => ipcRenderer.invoke('products:create', input),
  deleteProduct: (slug) => ipcRenderer.invoke('products:delete', slug),
  resolveProjectPath: (slug, relativePath) =>
    ipcRenderer.invoke('products:resolvePath', slug, relativePath),
  previewImagePrompt: (input) => ipcRenderer.invoke('products:previewImagePrompt', input),

  // Job Operations & Manual QA
  updateJobPrompt: (slug, jobId, prompt) =>
    ipcRenderer.invoke('jobs:updatePrompt', slug, jobId, prompt),
  uploadManualFrame: (slug, jobId, sourcePath) =>
    ipcRenderer.invoke('jobs:uploadManualFrame', slug, jobId, sourcePath),
  runQaForJob: (slug, jobId) => ipcRenderer.invoke('jobs:runQa', slug, jobId),
  setJobManualStatus: (slug, jobId, status) =>
    ipcRenderer.invoke('jobs:setManualStatus', slug, jobId, status),
  retryJob: (slug, jobId, options) => ipcRenderer.invoke('jobs:retry', slug, jobId, options),
  updateJobVideoConfig: (slug, jobId, patch) =>
    ipcRenderer.invoke('jobs:updateVideoConfig', slug, jobId, patch),
  exportVideoPrompts: (slug) => ipcRenderer.invoke('jobs:exportVideoPrompts', slug),
  clearQueue: (slug, mode) => ipcRenderer.invoke('jobs:clearQueue', slug, mode),

  // Flow Worker Control
  getFlowWorkerState: () => ipcRenderer.invoke('worker:getState'),
  connectFlowBrowser: () => ipcRenderer.invoke('worker:connectBrowser'),
  toggleFlowBrowserVisibility: () => ipcRenderer.invoke('worker:toggleVisibility'),
  closeFlowBrowser: () => ipcRenderer.invoke('worker:closeBrowser'),
  startQueue: (slug, jobIds) => ipcRenderer.invoke('worker:startQueue', slug, jobIds),
  pauseQueue: () => ipcRenderer.invoke('worker:pauseQueue'),
  resumeQueue: () => ipcRenderer.invoke('worker:resumeQueue'),
  cancelQueue: () => ipcRenderer.invoke('worker:cancelQueue'),
  clearWorkerLogs: () => ipcRenderer.invoke('worker:clearLogs'),

  // Auto-Updater
  getUpdateState: () => ipcRenderer.invoke('updater:getState'),
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  downloadUpdate: () => ipcRenderer.invoke('updater:download'),
  installUpdate: () => ipcRenderer.invoke('updater:install'),

  // Format Extractor & Blueprint Library (_FORMATOS/)
  listFormats: () => ipcRenderer.invoke('formats:list'),
  getFormat: (slug) => ipcRenderer.invoke('formats:get', slug),
  saveFormat: (blueprint) => ipcRenderer.invoke('formats:save', blueprint),
  deleteFormat: (slug) => ipcRenderer.invoke('formats:delete', slug),
  extractFormatFromVideo: (videoPath, customName) =>
    ipcRenderer.invoke('formats:extract', videoPath, customName),
  saveFormatFrame: (slug, sceneId) =>
    ipcRenderer.invoke('formats:saveFrame', slug, sceneId),
  exportAllFormatFrames: (slug) =>
    ipcRenderer.invoke('formats:exportAllFrames', slug),

  // Auto-Editor (FFmpeg)
  checkMediaTools: () => ipcRenderer.invoke('editor:checkTools'),
  probeVideoFile: (filePath) => ipcRenderer.invoke('editor:probeVideo', filePath),
  renderAutoEditorVideo: (request) => ipcRenderer.invoke('editor:render', request),

  // Events
  onWorkerStateChange: (cb) => {
    const listener = (_event: IpcRendererEvent, state: FlowWorkerState) => cb(state);
    ipcRenderer.on('worker:state', listener);
    return () => {
      ipcRenderer.removeListener('worker:state', listener);
    };
  },
  onProjectUpdated: (cb) => {
    const listener = (_event: IpcRendererEvent, project: ProductProject) => cb(project);
    ipcRenderer.on('project:updated', listener);
    return () => {
      ipcRenderer.removeListener('project:updated', listener);
    };
  },
  onUpdateStateChange: (cb) => {
    const listener = (_event: IpcRendererEvent, state: UpdateState) => cb(state);
    ipcRenderer.on('updater:state', listener);
    return () => {
      ipcRenderer.removeListener('updater:state', listener);
    };
  },
  onFormatExtractProgress: (cb) => {
    const listener = (_event: IpcRendererEvent, progress: ExtractFormatProgress) => cb(progress);
    ipcRenderer.on('formats:extractProgress', listener);
    return () => {
      ipcRenderer.removeListener('formats:extractProgress', listener);
    };
  },
  onEditorRenderProgress: (cb) => {
    const listener = (_event: IpcRendererEvent, progress: AutoEditorProgress) => cb(progress);
    ipcRenderer.on('editor:renderProgress', listener);
    return () => {
      ipcRenderer.removeListener('editor:renderProgress', listener);
    };
  },
};

contextBridge.exposeInMainWorld('studioApi', studioApi);
