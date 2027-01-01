import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import type {
  FlowWorkerLogEntry,
  FlowWorkerState,
  FlowWorkerStatus,
  GenerationJob,
  IpcResult,
  JobAttemptRecord,
  ProductProject,
} from '../../src/shared/types';
import { MODEL_ANGLE_LABELS } from '../../src/shared/types';
import { generateImagePrompt } from '../prompts/imagePrompts';
import { inspectFrameWithAntigravity } from '../qa/antigravityQa';
import { inspectFrameWithGemini } from '../qa/geminiQa';
import type { PreferencesManager } from '../store/preferences';
import {
  getBaseModel,
  getProduct,
  resolveProjectFilePath,
  saveGeneratedFrameBuffer,
  saveProduct,
} from '../store/workspace';
import { FlowAbortError, FlowAuthRequiredError, FlowDriver } from './flowDriver';
import type { FlowLogLevel } from './flowDriver';

const MAX_LOGS = 200;

export interface FlowWorkerOptions {
  preferences: PreferencesManager;
  onStateChange: (state: FlowWorkerState) => void;
  onProjectUpdated: (project: ProductProject) => void;
  onNotify?: (title: string, body: string) => void;
}

const RUNNABLE_STATUSES = new Set<GenerationJob['status']>([
  'pending',
  'queued',
  'retry_scheduled',
  'failed',
  'cancelled',
]);

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

export class FlowWorker {
  private readonly preferences: PreferencesManager;
  private readonly onStateChange: (state: FlowWorkerState) => void;
  private readonly onProjectUpdated: (project: ProductProject) => void;
  private readonly onNotify?: (title: string, body: string) => void;
  private readonly driver: FlowDriver;

  private status: FlowWorkerStatus = 'idle';
  private browserOpen = false;
  private browserVisible = false;
  private activeProjectSlug: string | null = null;
  private activeJobId: string | null = null;
  private authMessage: string | null = null;
  private lastError: string | null = null;
  private logs: FlowWorkerLogEntry[] = [];

  private pendingQueue: string[] = [];
  private pauseRequested = false;
  private cancelRequested = false;
  private currentAbortController: AbortController | null = null;
  private resumeGateResolve: (() => void) | null = null;
  private loopPromise: Promise<void> | null = null;

  constructor(options: FlowWorkerOptions) {
    this.preferences = options.preferences;
    this.onStateChange = options.onStateChange;
    this.onProjectUpdated = options.onProjectUpdated;
    this.onNotify = options.onNotify;

    this.driver = new FlowDriver({
      getProfileDir: () => this.preferences.getFlowProfileDir(),
      getSelectorsFilePath: () => this.preferences.getSelectorsFilePath(),
      getFlowUrl: () => this.preferences.getSettings().flowUrl,
      getBrowserExecutablePath: () => this.preferences.getSettings().browserExecutablePath,
      onBrowserClosed: () => {
        this.browserOpen = false;
        this.browserVisible = false;
        this.addLog('warn', 'Janela do navegador Google Flow foi fechada.');
        if (this.status === 'running') {
          this.currentAbortController?.abort();
        }
        this.emitState();
      },
    });
  }

  getState(): FlowWorkerState {
    return {
      status: this.status,
      browserOpen: this.browserOpen,
      browserVisible: this.browserVisible,
      activeProjectSlug: this.activeProjectSlug,
      activeJobId: this.activeJobId,
      authMessage: this.authMessage,
      lastError: this.lastError,
      logs: this.logs.map((entry) => ({ ...entry })),
    };
  }

  async connectBrowser(): Promise<IpcResult<FlowWorkerState>> {
    try {
      this.lastError = null;
      this.addLog('info', 'Conectando ao navegador do Google Flow...');
      await this.driver.open({
        startMinimized: false,
        navigateToFlow: true,
        onLog: (level, msg) => this.addLog(level, msg),
      });
      await this.driver.showWindow();
      this.browserOpen = this.driver.isOpen();
      this.browserVisible = this.driver.isVisible();

      const sessionStatus = await this.driver.checkSessionAndChallenge();
      if (sessionStatus === 'signed_out') {
        this.authMessage =
          'Sessão do Google Flow desconectada. Faça login na janela do navegador aberta e clique em Retomar ou iniciar fila.';
        this.addLog('warn', this.authMessage);
      } else if (sessionStatus === 'captcha') {
        this.authMessage =
          'Verificação humana (CAPTCHA) detectada no Google Flow. Resolva manualmente na janela do navegador.';
        this.addLog('warn', this.authMessage);
      } else {
        this.authMessage = null;
        this.addLog('success', 'Google Flow conectado e sessão pronta para uso.');
      }

      this.emitState();
      return { ok: true, data: this.getState() };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.lastError = message;
      this.browserOpen = this.driver.isOpen();
      this.browserVisible = this.driver.isVisible();
      this.addLog('error', `Falha ao abrir navegador: ${message}`);
      this.emitState();
      return { ok: false, error: message, data: this.getState() };
    }
  }

  async toggleVisibility(): Promise<FlowWorkerState> {
    if (!this.driver.isOpen()) {
      this.browserOpen = false;
      this.browserVisible = false;
      this.emitState();
      return this.getState();
    }

    if (this.browserVisible) {
      await this.driver.hideWindow();
      this.browserVisible = false;
      this.addLog('info', 'Janela do Google Flow minimizada.');
    } else {
      await this.driver.showWindow();
      this.browserVisible = true;
      this.addLog('info', 'Janela do Google Flow exibida em primeiro plano.');
    }

    this.emitState();
    return this.getState();
  }

  async closeBrowser(): Promise<FlowWorkerState> {
    if (this.loopPromise) {
      await this.cancel();
    }
    await this.driver.close();
    this.browserOpen = false;
    this.browserVisible = false;
    this.authMessage = null;
    if (this.status === 'paused' || this.status === 'paused_auth') {
      this.status = 'idle';
    }
    this.addLog('info', 'Navegador do Google Flow encerrado.');
    this.emitState();
    return this.getState();
  }

  async startQueue(slug: string, jobIds?: string[]): Promise<IpcResult<FlowWorkerState>> {
    if (this.loopPromise || this.status === 'running' || this.status === 'stopping') {
      return {
        ok: false,
        error: 'A fila já está ativa. Pause ou cancele a fila atual antes de iniciar outra.',
        data: this.getState(),
      };
    }

    const settings = this.preferences.getSettings();
    const rootFolder = settings.rootFolder;
    const project = await getProduct(rootFolder, slug);
    if (!project) {
      return {
        ok: false,
        error: `Produto "${slug}" não encontrado.`,
        data: this.getState(),
      };
    }

    const explicitIds = jobIds && jobIds.length > 0 ? new Set(jobIds) : null;
    const selectedJobs = project.jobs.filter((job) => {
      if (explicitIds) {
        return explicitIds.has(job.id);
      }
      return RUNNABLE_STATUSES.has(job.status);
    });

    if (selectedJobs.length === 0) {
      return {
        ok: false,
        error: 'Nenhum job pendente para executar neste produto.',
        data: this.getState(),
      };
    }

    const now = new Date().toISOString();
    const selectedSet = new Set(selectedJobs.map((job) => job.id));
    for (const job of project.jobs) {
      if (selectedSet.has(job.id)) {
        job.status = 'queued';
        job.lastError = undefined;
        job.updatedAt = now;
      }
    }

    const savedProject = await saveProduct(rootFolder, project);
    this.onProjectUpdated(savedProject);

    this.pendingQueue = selectedJobs.map((job) => job.id);
    this.activeProjectSlug = slug;
    this.activeJobId = null;
    this.authMessage = null;
    this.lastError = null;
    this.pauseRequested = false;
    this.cancelRequested = false;
    this.status = 'running';

    if (settings.startBrowserMinimized && this.driver.isOpen() && this.driver.isVisible()) {
      await this.driver.hideWindow().catch(() => {});
      this.browserVisible = this.driver.isVisible();
    }

    this.addLog(
      'info',
      `Fila iniciada para "${project.name}" com ${selectedJobs.length} job(s).`
    );
    this.emitState();

    this.loopPromise = this.runLoop().finally(() => {
      this.loopPromise = null;
    });

    return { ok: true, data: this.getState() };
  }

  async pause(): Promise<FlowWorkerState> {
    if (this.status !== 'running') {
      return this.getState();
    }

    this.pauseRequested = true;
    this.currentAbortController?.abort();
    this.addLog('warn', 'Pausa solicitada pelo usuário...');
    this.emitState();
    return this.getState();
  }

  async resume(): Promise<FlowWorkerState> {
    if (this.status !== 'paused' && this.status !== 'paused_auth') {
      return this.getState();
    }

    this.pauseRequested = false;
    this.authMessage = null;
    this.lastError = null;
    this.status = 'running';
    this.addLog('info', 'Retomando processamento da fila...');
    this.emitState();

    if (this.resumeGateResolve) {
      const resolve = this.resumeGateResolve;
      this.resumeGateResolve = null;
      resolve();
    } else if (!this.loopPromise && this.activeProjectSlug && this.pendingQueue.length > 0) {
      this.loopPromise = this.runLoop().finally(() => {
        this.loopPromise = null;
      });
    }

    return this.getState();
  }

  async cancel(): Promise<FlowWorkerState> {
    if (!this.loopPromise && this.status === 'idle') {
      return this.getState();
    }

    this.cancelRequested = true;
    this.pauseRequested = false;
    this.status = 'stopping';
    this.addLog('warn', 'Cancelando fila...');
    this.emitState();

    this.currentAbortController?.abort();
    if (this.resumeGateResolve) {
      const resolve = this.resumeGateResolve;
      this.resumeGateResolve = null;
      resolve();
    }

    if (this.loopPromise) {
      await this.loopPromise;
    }

    await this.markPendingJobsCancelled();
    this.pendingQueue = [];
    this.activeJobId = null;
    this.activeProjectSlug = null;
    this.authMessage = null;
    this.status = 'idle';
    this.cancelRequested = false;
    this.pauseRequested = false;
    this.addLog('info', 'Fila cancelada.');
    this.emitState();
    return this.getState();
  }

  clearLogs(): FlowWorkerState {
    this.logs = [];
    this.emitState();
    return this.getState();
  }

  async dispose(): Promise<void> {
    try {
      await this.cancel();
    } catch {
      // Best-effort shutdown.
    }
    await this.driver.dispose();
    this.browserOpen = false;
    this.browserVisible = false;
  }

  private async runLoop(): Promise<void> {
    try {
      while (this.pendingQueue.length > 0) {
        if (this.cancelRequested) {
          break;
        }

        if (this.pauseRequested) {
          await this.enterPausedState('paused', null);
          if (this.cancelRequested) break;
          continue;
        }

        const slug = this.activeProjectSlug;
        if (!slug) break;

        const jobId = this.pendingQueue.shift();
        if (!jobId) break;

        await this.processJob(slug, jobId);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.lastError = message;
      this.status = 'error';
      this.addLog('error', `Erro inesperado na fila: ${message}`);
      this.emitState();
      return;
    }

    if (this.cancelRequested) {
      return;
    }

    this.activeJobId = null;
    this.activeProjectSlug = null;
    this.authMessage = null;
    this.status = 'idle';
    this.addLog('success', 'Fila concluída.');
    this.emitState();
  }

  private async processJob(slug: string, jobId: string): Promise<void> {
    const settings = this.preferences.getSettings();
    const rootFolder = settings.rootFolder;

    let project = await getProduct(rootFolder, slug);
    if (!project) {
      this.addLog('error', `Produto "${slug}" não encontrado. Pulando job.`, jobId);
      return;
    }

    let job = project.jobs.find((item) => item.id === jobId);
    if (!job) {
      this.addLog('warn', `Job "${jobId}" não encontrado no projeto. Pulando.`, jobId);
      return;
    }

    const baseModel = await getBaseModel(rootFolder);
    const baseAsset = baseModel.angles[job.modelAngle];
    if (!baseAsset || !(await fileExists(baseAsset.absolutePath))) {
      const angleLabel = MODEL_ANGLE_LABELS[job.modelAngle] ?? job.modelAngle;
      const errMsg = `Imagem da modelo base (${angleLabel}) não cadastrada em _BASE_MODELO.`;
      job.status = 'failed';
      job.lastError = errMsg;
      job.updatedAt = new Date().toISOString();
      project = await saveProduct(rootFolder, project);
      this.onProjectUpdated(project);
      this.addLog('error', errMsg, job.id);
      return;
    }

    if (!job.realPhotoPath) {
      const errMsg = 'Este job não possui foto real associada.';
      job.status = 'failed';
      job.lastError = errMsg;
      job.updatedAt = new Date().toISOString();
      project = await saveProduct(rootFolder, project);
      this.onProjectUpdated(project);
      this.addLog('error', errMsg, job.id);
      return;
    }

    let realPhotoAbsPath: string;
    try {
      realPhotoAbsPath = resolveProjectFilePath(rootFolder, slug, job.realPhotoPath);
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      job.status = 'failed';
      job.lastError = errMsg;
      job.updatedAt = new Date().toISOString();
      project = await saveProduct(rootFolder, project);
      this.onProjectUpdated(project);
      this.addLog('error', errMsg, job.id);
      return;
    }

    if (!(await fileExists(realPhotoAbsPath))) {
      const errMsg = `Foto real do produto não encontrada: ${job.realPhotoPath}`;
      job.status = 'failed';
      job.lastError = errMsg;
      job.updatedAt = new Date().toISOString();
      project = await saveProduct(rootFolder, project);
      this.onProjectUpdated(project);
      this.addLog('error', errMsg, job.id);
      return;
    }

    const attemptStartedAt = new Date().toISOString();
    const jobColor = job.color;
    const jobTake = job.take;
    const promptUsed = job.prompt;
    const retryInstructionUsed = job.retryInstruction;

    job.status = 'generating';
    job.lastError = undefined;
    job.updatedAt = attemptStartedAt;
    project = await saveProduct(rootFolder, project);
    this.onProjectUpdated(project);

    this.activeJobId = job.id;
    this.emitState();

    const nextAttemptNum = job.attempt + 1;
    this.addLog(
      'info',
      `[${job.color} / ${job.take}] Gerando tentativa v${nextAttemptNum} no Google Flow...`,
      job.id
    );

    const controller = new AbortController();
    this.currentAbortController = controller;

    try {
      if (!this.driver.isOpen()) {
        await this.driver.open({
          startMinimized: settings.startBrowserMinimized,
          navigateToFlow: true,
          signal: controller.signal,
          onLog: (level, msg) => this.addLog(level, msg, job?.id),
        });
        this.browserOpen = this.driver.isOpen();
        this.browserVisible = this.driver.isVisible();
        this.emitState();
      }

      const generated = await this.driver.generateImage({
        baseModelPath: baseAsset.absolutePath,
        realPhotoPath: realPhotoAbsPath,
        prompt: promptUsed,
        imageModel: settings.flowImageModel,
        outputsPerPrompt: settings.flowOutputsPerPrompt,
        signal: controller.signal,
        onLog: (level, msg) => this.addLog(level, msg, job?.id),
      });

      this.currentAbortController = null;

      // Save generated frame buffer (workspace increments job.attempt and sets generatedFramePath).
      const savedFrame = await saveGeneratedFrameBuffer(
        rootFolder,
        slug,
        job.id,
        generated.buffer,
        generated.ext
      );
      project = savedFrame.project;
      job = project.jobs.find((item) => item.id === jobId);
      if (!job) return;

      this.onProjectUpdated(project);
      this.addLog(
        'success',
        `[${job.color} / ${job.take}] Frame salvo em ${savedFrame.frameRelativePath}.`,
        job.id
      );

      // Run visual QA via configured provider (default: Antigravity CLI, no API key required).
      const useAntigravity = settings.qaProvider === 'antigravity_cli';
      const geminiApiKey = useAntigravity ? null : this.preferences.getGeminiApiKey();
      const attemptRecord: JobAttemptRecord = {
        attempt: job.attempt,
        prompt: promptUsed,
        retryInstruction: retryInstructionUsed,
        generatedFramePath: savedFrame.frameRelativePath,
        startedAt: attemptStartedAt,
      };

      if (!useAntigravity && !geminiApiKey) {
        attemptRecord.finishedAt = new Date().toISOString();
        job.attempts.push(attemptRecord);
        job.status = 'manual_review';
        job.updatedAt = new Date().toISOString();
        project = await saveProduct(rootFolder, project);
        this.onProjectUpdated(project);
        this.addLog(
          'warn',
          'Chave da API Gemini não configurada em Configurações (ou mude o provedor para Antigravity CLI). Frame enviado para revisão manual.',
          job.id
        );
        return;
      }

      job.status = 'qa_running';
      job.updatedAt = new Date().toISOString();
      project = await saveProduct(rootFolder, project);
      this.onProjectUpdated(project);

      this.addLog(
        'info',
        useAntigravity
          ? `[${job.color} / ${job.take}] Executando QA visual via Antigravity CLI (${settings.agyModel})...`
          : `[${job.color} / ${job.take}] Executando QA visual com Gemini (${settings.geminiModel})...`,
        job.id
      );

      try {
        const qaResult = useAntigravity
          ? await inspectFrameWithAntigravity({
              executablePath: settings.agyExecutablePath,
              model: settings.agyModel,
              realPhotoPath: realPhotoAbsPath,
              generatedFramePath: savedFrame.frameAbsolutePath,
              expectedColor: job.color,
              category: project.category,
              take: job.take,
              fabricNotes: project.fabricNotes,
              extraInstructions: project.extraInstructions,
            })
          : await inspectFrameWithGemini({
              apiKey: geminiApiKey!,
              model: settings.geminiModel,
              realPhotoPath: realPhotoAbsPath,
              generatedFramePath: savedFrame.frameAbsolutePath,
              expectedColor: job.color,
              category: project.category,
              take: job.take,
              fabricNotes: project.fabricNotes,
              extraInstructions: project.extraInstructions,
            });

        // Reload latest project in case user touched another job concurrently.
        const latestProject = (await getProduct(rootFolder, slug)) ?? project;
        const latestJob = latestProject.jobs.find((item) => item.id === jobId);
        if (!latestJob) return;

        attemptRecord.qaResult = qaResult;
        attemptRecord.finishedAt = new Date().toISOString();
        latestJob.attempts.push(attemptRecord);
        latestJob.qaResult = qaResult;
        latestJob.lastError = undefined;

        const retriesUsed = Math.max(0, latestJob.attempt - 1);

        if (qaResult.status === 'approved') {
          latestJob.status = 'approved';
          latestJob.updatedAt = new Date().toISOString();
          const persisted = await saveProduct(rootFolder, latestProject);
          this.onProjectUpdated(persisted);
          this.addLog(
            'success',
            `[${latestJob.color} / ${latestJob.take}] Aprovado no QA (nota ${qaResult.score}/100).`,
            latestJob.id
          );
        } else if (qaResult.status === 'retry' && retriesUsed < latestJob.maxRetries) {
          const retryNote = qaResult.retry_instruction.trim();
          latestJob.retryInstruction = retryNote || undefined;
          latestJob.prompt = generateImagePrompt({
            category: latestProject.category,
            color: latestJob.color,
            take: latestJob.take,
            fabricNotes: latestProject.fabricNotes,
            extraInstructions: latestProject.extraInstructions,
            settingDescription: latestProject.settingDescription,
            retryInstruction: retryNote,
            skinTone: baseModel.skinTone,
            bodyBuild: baseModel.bodyBuild,
          });
          latestJob.status = 'retry_scheduled';
          latestJob.updatedAt = new Date().toISOString();

          const persisted = await saveProduct(rootFolder, latestProject);
          this.onProjectUpdated(persisted);

          // Immediately re-queue at the front so retry executes next.
          this.pendingQueue.unshift(latestJob.id);
          this.addLog(
            'warn',
            `[${latestJob.color} / ${latestJob.take}] QA pediu ajuste (nota ${qaResult.score}/100). Reagendando tentativa ${latestJob.attempt + 1}/${latestJob.maxRetries + 1}...`,
            latestJob.id
          );
        } else {
          latestJob.status = 'manual_review';
          latestJob.retryInstruction = qaResult.retry_instruction.trim() || latestJob.retryInstruction;
          latestJob.updatedAt = new Date().toISOString();
          const persisted = await saveProduct(rootFolder, latestProject);
          this.onProjectUpdated(persisted);
          this.addLog(
            'warn',
            `[${latestJob.color} / ${latestJob.take}] Enviado para revisão manual (nota ${qaResult.score}/100).`,
            latestJob.id
          );
        }
      } catch (qaError) {
        const qaMsg = qaError instanceof Error ? qaError.message : String(qaError);
        attemptRecord.error = `Erro no QA Gemini: ${qaMsg}`;
        attemptRecord.finishedAt = new Date().toISOString();
        job.attempts.push(attemptRecord);
        job.status = 'manual_review';
        job.lastError = `Frame salvo, mas QA Gemini falhou: ${qaMsg}`;
        job.updatedAt = new Date().toISOString();
        const persisted = await saveProduct(rootFolder, project);
        this.onProjectUpdated(persisted);
        this.addLog('error', `Falha no QA Gemini (${qaMsg}). Frame mantido em revisão manual.`, job.id);
      }
    } catch (error) {
      this.currentAbortController = null;

      if (error instanceof FlowAuthRequiredError) {
        // Put the job back at the front and pause for human login / CAPTCHA resolution.
        this.pendingQueue.unshift(jobId);

        const latestProject = (await getProduct(rootFolder, slug)) ?? project;
        const latestJob = latestProject.jobs.find((item) => item.id === jobId);
        if (latestJob) {
          latestJob.status = 'queued';
          latestJob.updatedAt = new Date().toISOString();
          const persisted = await saveProduct(rootFolder, latestProject);
          this.onProjectUpdated(persisted);
        }

        const authMsg =
          error.kind === 'captcha'
            ? 'Verificação humana (CAPTCHA) detectada no Google Flow. Resolva manualmente na janela do navegador aberta e clique em Retomar.'
            : 'Sessão do Google Flow desconectada ou expirada. Faça login na janela do navegador aberta e clique em Retomar.';

        await this.driver.showWindow();
        this.browserOpen = this.driver.isOpen();
        this.browserVisible = this.driver.isVisible();
        this.onNotify?.('TikTok Shop Studio — Ação necessária no navegador', authMsg);

        await this.enterPausedState('paused_auth', authMsg);
        return;
      }

      if (error instanceof FlowAbortError) {
        if (this.cancelRequested) {
          // Put job back so cancel() marks it cancelled cleanly.
          this.pendingQueue.unshift(jobId);
          return;
        }
        if (this.pauseRequested) {
          this.pendingQueue.unshift(jobId);
          const latestProject = (await getProduct(rootFolder, slug)) ?? project;
          const latestJob = latestProject.jobs.find((item) => item.id === jobId);
          if (latestJob) {
            latestJob.status = 'queued';
            latestJob.updatedAt = new Date().toISOString();
            const persisted = await saveProduct(rootFolder, latestProject);
            this.onProjectUpdated(persisted);
          }
          await this.enterPausedState('paused', null);
          return;
        }
      }

      const errMsg =
        error instanceof FlowAbortError && !this.driver.isOpen()
          ? 'Janela do navegador Google Flow foi fechada durante a geração.'
          : error instanceof Error
            ? error.message
            : String(error);
      const latestProject = (await getProduct(rootFolder, slug)) ?? project;
      const latestJob = latestProject.jobs.find((item) => item.id === jobId);
      if (latestJob) {
        latestJob.attempts.push({
          attempt: latestJob.attempt + 1,
          prompt: promptUsed,
          retryInstruction: retryInstructionUsed,
          error: errMsg,
          startedAt: attemptStartedAt,
          finishedAt: new Date().toISOString(),
        });
        latestJob.status = 'failed';
        latestJob.lastError = errMsg;
        latestJob.updatedAt = new Date().toISOString();
        const persisted = await saveProduct(rootFolder, latestProject);
        this.onProjectUpdated(persisted);
      }

      this.lastError = errMsg;
      this.addLog('error', `[${jobColor} / ${jobTake}] Falha na geração: ${errMsg}`, jobId);
      this.emitState();
    } finally {
      this.currentAbortController = null;
      this.activeJobId = null;
      this.emitState();
    }
  }

  private async enterPausedState(
    targetStatus: 'paused' | 'paused_auth',
    authMsg: string | null
  ): Promise<void> {
    this.status = targetStatus;
    this.authMessage = authMsg;
    this.activeJobId = null;
    this.addLog(
      'warn',
      authMsg ?? 'Fila pausada. Clique em Retomar para continuar do ponto em que parou.'
    );
    this.emitState();

    await new Promise<void>((resolve) => {
      this.resumeGateResolve = resolve;
    });
  }

  private async markPendingJobsCancelled(): Promise<void> {
    const slug = this.activeProjectSlug;
    if (!slug) return;

    const rootFolder = this.preferences.getSettings().rootFolder;
    const project = await getProduct(rootFolder, slug);
    if (!project) return;

    const pendingSet = new Set(this.pendingQueue);
    const now = new Date().toISOString();
    let changed = false;

    for (const job of project.jobs) {
      if (
        pendingSet.has(job.id) ||
        job.status === 'queued' ||
        job.status === 'generating' ||
        job.status === 'retry_scheduled'
      ) {
        job.status = 'cancelled';
        job.updatedAt = now;
        changed = true;
      }
    }

    if (changed) {
      const saved = await saveProduct(rootFolder, project);
      this.onProjectUpdated(saved);
    }
  }

  private addLog(level: FlowLogLevel, message: string, jobId?: string): void {
    this.logs.push({
      id: crypto.randomBytes(6).toString('hex'),
      timestamp: new Date().toISOString(),
      level,
      message,
      jobId,
    });
    if (this.logs.length > MAX_LOGS) {
      this.logs.splice(0, this.logs.length - MAX_LOGS);
    }
    this.emitState();
  }

  private emitState(): void {
    this.onStateChange(this.getState());
  }
}
