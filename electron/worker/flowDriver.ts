import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { chromium } from 'playwright-core';
import type { Browser, BrowserContext, CDPSession, Download, Locator, Page } from 'playwright-core';

export interface FlowSelectorsConfig {
  $schema?: string;
  version?: string;
  description?: string;
  flowUrl: string;
  timeouts: {
    navigationMs: number;
    elementMs: number;
    generationMs: number;
    pollIntervalMs: number;
  };
  auth: {
    signedOutUrlPatterns: string[];
    signedInSelectors?: string[];
    signedOutSelectors: string[];
    captchaSelectors: string[];
  };
  workspace: {
    dismissPopupButtons: string[];
    newProjectButton: string[];
    modeTabImage: string[];
    modelSelectorTrigger: string[];
    modelOptionNanoBanana3: string[];
    modelOptionNanoBanana21?: string[];
    modelOptionNanoBanana2?: string[];
    aspectRatioTrigger: string[];
    aspectRatio916Option: string[];
    outputsTrigger?: string[];
    outputsOption1?: string[];
    outputsOption2?: string[];
    outputsOption4?: string[];
    attachButton: string[];
    uploadMenuOption: string[];
    fileInput: string[];
    promptTextarea: string[];
    generateButton: string[];
    generatingIndicators: string[];
    resultImages: string[];
    downloadButton: string[];
    errorBanner: string[];
  };
}

export type FlowSessionStatus = 'ok' | 'signed_out' | 'captcha';
export type FlowLogLevel = 'info' | 'warn' | 'error' | 'success';

export class FlowAbortError extends Error {
  constructor(message = 'Operação interrompida.') {
    super(message);
    this.name = 'FlowAbortError';
  }
}

export class FlowAuthRequiredError extends Error {
  readonly kind: 'signed_out' | 'captcha';

  constructor(kind: 'signed_out' | 'captcha', message?: string) {
    super(
      message ??
        (kind === 'captcha'
          ? 'Verificação humana (CAPTCHA) detectada no Google Flow.'
          : 'Sessão do Google Flow desconectada. Faça login manualmente.')
    );
    this.name = 'FlowAuthRequiredError';
    this.kind = kind;
  }
}

export interface GenerateImageParams {
  baseModelPath: string;
  realPhotoPath: string;
  prompt: string;
  imageModel?: 'Nano Banana 2.1' | 'Nano Banana 3' | 'Nano Banana 2';
  outputsPerPrompt?: 1 | 2 | 4;
  signal?: AbortSignal;
  onLog?: (level: FlowLogLevel, message: string) => void;
}

export interface GenerateImageResult {
  buffer: Buffer;
  ext: string;
}

export interface FlowDriverOptions {
  getProfileDir: () => string;
  getSelectorsFilePath: () => string;
  getFlowUrl: () => string;
  getBrowserExecutablePath: () => string;
  onBrowserClosed?: () => void;
}

interface ImageCandidate {
  src: string;
  complete: boolean;
  naturalWidth: number;
  naturalHeight: number;
}

interface LaunchCandidate {
  label: string;
  channel?: 'chrome' | 'msedge';
  executablePath?: string;
}

const DEFAULT_TIMEOUTS = {
  navigationMs: 45000,
  elementMs: 15000,
  generationMs: 180000,
  pollIntervalMs: 2500,
};

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new FlowAbortError();
  }
}

async function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  throwIfAborted(signal);
  if (ms <= 0) return;

  await new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new FlowAbortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

function asPositiveNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

function detectImageExtFromBuffer(buffer: Buffer, hint?: string): string {
  if (buffer.length >= 8) {
    // PNG signature: 89 50 4E 47 0D 0A 1A 0A
    if (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    ) {
      return 'png';
    }
    // JPEG signature: FF D8 FF
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return 'jpg';
    }
    // WEBP signature: RIFF....WEBP
    if (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    ) {
      return 'webp';
    }
  }

  const normalizedHint = (hint ?? '').toLowerCase();
  if (normalizedHint.includes('webp')) return 'webp';
  if (normalizedHint.includes('jpeg') || normalizedHint.includes('jpg')) return 'jpg';
  return 'png';
}

function isProfileLockError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    msg.includes('singletonlock') ||
    msg.includes('processsingleton') ||
    msg.includes('ebusy') ||
    msg.includes('already in use') ||
    msg.includes('opening in existing browser session') ||
    msg.includes('user data directory is already in use')
  );
}

function isExecutableMissingError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    msg.includes("executable doesn't exist") ||
    msg.includes('not found') ||
    msg.includes('enoent') ||
    msg.includes('distribution') ||
    msg.includes('failed to launch') ||
    msg.includes('browserType.launchPersistentContext'.toLowerCase())
  );
}

function getKnownSystemBrowserPaths(): string[] {
  const candidates: string[] = [];
  if (process.platform === 'win32') {
    const programFiles = process.env.PROGRAMFILES ?? 'C:\\Program Files';
    const programFilesX86 = process.env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)';
    const localAppData = process.env.LOCALAPPDATA ?? '';
    candidates.push(
      path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
    );
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Chromium.app/Contents/MacOS/Chromium'
    );
  } else {
    candidates.push(
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/microsoft-edge',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser'
    );
  }

  return candidates.filter((candidate) => candidate.length > 0 && fsSync.existsSync(candidate));
}

function findFreeLocalPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        server.close(() => reject(new Error('Não foi possível alocar porta local para o navegador.')));
        return;
      }
      const { port } = addr;
      server.close(() => resolve(port));
    });
  });
}

async function waitForCdpEndpoint(
  port: number,
  child: ChildProcess,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<string> {
  const endpointUrl = `http://127.0.0.1:${port}/json/version`;
  const startedAt = Date.now();
  let exitCode: number | null = null;
  let exited = false;
  let spawnError: Error | null = null;

  const onExit = (code: number | null) => {
    exited = true;
    exitCode = code;
  };
  const onError = (err: Error) => {
    spawnError = err;
  };
  child.once('exit', onExit);
  child.once('error', onError);

  try {
    while (Date.now() - startedAt < timeoutMs) {
      throwIfAborted(signal);
      if (spawnError) throw spawnError;
      if (exited) {
        throw new Error(
          `O navegador encerrou antes de aceitar conexão (código ${exitCode ?? 'desconhecido'}).`
        );
      }
      try {
        const res = await fetch(endpointUrl, { signal: AbortSignal.timeout(1000) });
        if (res.ok) {
          return `http://127.0.0.1:${port}`;
        }
      } catch {
        // Browser is still starting up.
      }
      await abortableSleep(250, signal);
    }
    throw new Error('Tempo esgotado aguardando inicialização do navegador.');
  } finally {
    child.removeListener('exit', onExit);
    child.removeListener('error', onError);
  }
}

async function waitForProcessExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) return true;
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      child.removeListener('exit', onExit);
      resolve(false);
    }, timeoutMs);
    const onExit = () => {
      clearTimeout(timer);
      resolve(true);
    };
    child.once('exit', onExit);
  });
}

function forceKillProcessTree(child: ChildProcess): void {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    const killer = spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], {
      stdio: 'ignore',
      windowsHide: true,
    });
    killer.unref();
    return;
  }
  try {
    child.kill('SIGKILL');
  } catch {
    // Already exited.
  }
}

async function isProfileLikelyLocked(profileDir: string): Promise<boolean> {
  const lockFile = path.join(profileDir, 'SingletonLock');
  try {
    await fs.access(lockFile);
    return true;
  } catch {
    return false;
  }
}

function buildLaunchCandidates(customExecutablePath: string): LaunchCandidate[] {
  const trimmed = customExecutablePath.trim();
  if (trimmed.length > 0) {
    return [{ label: `executável configurado (${trimmed})`, executablePath: trimmed }];
  }

  const list: LaunchCandidate[] = [];
  for (const binPath of getKnownSystemBrowserPaths()) {
    list.push({ label: `navegador do sistema (${path.basename(binPath)})`, executablePath: binPath });
  }

  // Fallback only if no system Chrome/Edge executable was found on disk.
  list.push({ label: 'Google Chrome (canal chrome)', channel: 'chrome' });
  list.push({ label: 'Microsoft Edge (canal msedge)', channel: 'msedge' });
  list.push({ label: 'Playwright Chromium integrado' });
  return list;
}

function normalizeUrlOriginAndPath(rawUrl: string): { origin: string; pathname: string } | null {
  try {
    const parsed = new URL(rawUrl);
    return {
      origin: parsed.origin.toLowerCase(),
      pathname: parsed.pathname.toLowerCase().replace(/\/+$/, ''),
    };
  } catch {
    return null;
  }
}

export class FlowDriver {
  private readonly options: FlowDriverOptions;
  private browser: Browser | null = null;
  private browserProcess: ChildProcess | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private visible = false;
  private closingPromise: Promise<void> | null = null;
  private closeNotified = false;

  constructor(options: FlowDriverOptions) {
    this.options = options;
  }

  isOpen(): boolean {
    return this.context !== null;
  }

  isVisible(): boolean {
    return this.context !== null && this.visible;
  }

  async loadSelectorsConfig(): Promise<FlowSelectorsConfig> {
    const filePath = this.options.getSelectorsFilePath();
    let raw: string;
    try {
      raw = await fs.readFile(filePath, 'utf8');
    } catch (error) {
      throw new Error(
        `Não foi possível ler o arquivo de seletores (${filePath}): ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }

    let parsed: unknown;
    try {
      const normalized = raw.replace(/^\uFEFF/, '').replace(/\r?\n/g, '\n');
      parsed = JSON.parse(normalized);
    } catch (error) {
      throw new Error(
        `Arquivo flow-selectors.json inválido (${filePath}): ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`Arquivo flow-selectors.json inválido (${filePath}): esperado objeto JSON.`);
    }

    const obj = parsed as Record<string, unknown>;
    const timeouts = (obj.timeouts ?? {}) as Record<string, unknown>;
    const auth = (obj.auth ?? {}) as Record<string, unknown>;
    const workspace = (obj.workspace ?? {}) as Record<string, unknown>;

    return {
      $schema: typeof obj.$schema === 'string' ? obj.$schema : undefined,
      version: typeof obj.version === 'string' ? obj.version : undefined,
      description: typeof obj.description === 'string' ? obj.description : undefined,
      flowUrl:
        typeof obj.flowUrl === 'string' && obj.flowUrl.trim().length > 0
          ? obj.flowUrl.trim()
          : 'https://labs.google/fx/tools/flow',
      timeouts: {
        navigationMs: asPositiveNumber(timeouts.navigationMs, DEFAULT_TIMEOUTS.navigationMs),
        elementMs: asPositiveNumber(timeouts.elementMs, DEFAULT_TIMEOUTS.elementMs),
        generationMs: asPositiveNumber(timeouts.generationMs, DEFAULT_TIMEOUTS.generationMs),
        pollIntervalMs: asPositiveNumber(timeouts.pollIntervalMs, DEFAULT_TIMEOUTS.pollIntervalMs),
      },
      auth: {
        signedOutUrlPatterns: asStringArray(auth.signedOutUrlPatterns),
        signedInSelectors: asStringArray(auth.signedInSelectors),
        signedOutSelectors: asStringArray(auth.signedOutSelectors),
        captchaSelectors: asStringArray(auth.captchaSelectors),
      },
      workspace: {
        dismissPopupButtons: asStringArray(workspace.dismissPopupButtons),
        newProjectButton: asStringArray(workspace.newProjectButton),
        modeTabImage: asStringArray(workspace.modeTabImage),
        modelSelectorTrigger: asStringArray(workspace.modelSelectorTrigger),
        modelOptionNanoBanana3: asStringArray(workspace.modelOptionNanoBanana3),
        modelOptionNanoBanana21: asStringArray(workspace.modelOptionNanoBanana21),
        modelOptionNanoBanana2: asStringArray(workspace.modelOptionNanoBanana2),
        aspectRatioTrigger: asStringArray(workspace.aspectRatioTrigger),
        aspectRatio916Option: asStringArray(workspace.aspectRatio916Option),
        outputsTrigger: asStringArray(workspace.outputsTrigger),
        outputsOption1: asStringArray(workspace.outputsOption1),
        outputsOption2: asStringArray(workspace.outputsOption2),
        outputsOption4: asStringArray(workspace.outputsOption4),
        attachButton: asStringArray(workspace.attachButton),
        uploadMenuOption: asStringArray(workspace.uploadMenuOption),
        fileInput: asStringArray(workspace.fileInput),
        promptTextarea: asStringArray(workspace.promptTextarea),
        generateButton: asStringArray(workspace.generateButton),
        generatingIndicators: asStringArray(workspace.generatingIndicators),
        resultImages: asStringArray(workspace.resultImages),
        downloadButton: asStringArray(workspace.downloadButton),
        errorBanner: asStringArray(workspace.errorBanner),
      },
    };
  }

  async open(options?: {
    startMinimized?: boolean;
    navigateToFlow?: boolean;
    signal?: AbortSignal;
    onLog?: (level: FlowLogLevel, message: string) => void;
  }): Promise<void> {
    throwIfAborted(options?.signal);
    const log = options?.onLog;

    if (this.closingPromise) {
      await this.closingPromise;
    }

    const config = await this.loadSelectorsConfig();
    const targetUrl = this.resolveTargetFlowUrl(config);

    if (!this.context) {
      const profileDir = this.options.getProfileDir();
      await fs.mkdir(profileDir, { recursive: true });

      const customExec = this.options.getBrowserExecutablePath().trim();
      if (customExec.length > 0 && !fsSync.existsSync(customExec)) {
        throw new Error(
          `Executável do navegador não encontrado em "${customExec}". Verifique o caminho em Configurações.`
        );
      }

      const candidates = buildLaunchCandidates(customExec);
      let launched: BrowserContext | null = null;
      let launchedBrowser: Browser | null = null;
      let launchedProcess: ChildProcess | null = null;
      let lastError: unknown = null;

      for (const candidate of candidates) {
        throwIfAborted(options?.signal);
        try {
          if (candidate.executablePath) {
            // Launch the user's real sandboxed Chrome/Edge directly (no --no-sandbox,
            // no --enable-automation flags) and attach via the documented CDP endpoint.
            log?.('info', `Abrindo ${candidate.label} com perfil persistente (modo seguro)...`);
            const port = await findFreeLocalPort();
            const args = [
              `--user-data-dir=${profileDir}`,
              `--remote-debugging-port=${port}`,
              '--remote-debugging-address=127.0.0.1',
              '--no-first-run',
              '--no-default-browser-check',
              '--window-size=1280,900',
            ];
            if (options?.startMinimized) {
              args.push('--start-minimized');
            }
            if (options?.navigateToFlow !== false) {
              args.push(targetUrl);
            }

            const child = spawn(candidate.executablePath, args, {
              stdio: 'ignore',
              windowsHide: false,
            });
            let cdpUrl: string;
            try {
              cdpUrl = await waitForCdpEndpoint(port, child, 20000, options?.signal);
            } catch (startupErr) {
              if (await isProfileLikelyLocked(profileDir)) {
                forceKillProcessTree(child);
                throw new Error(
                  'O perfil do navegador Google Flow já está em uso por outra janela. Feche a janela aberta do Chrome/Edge deste perfil e tente novamente.'
                );
              }
              forceKillProcessTree(child);
              throw startupErr;
            }

            const browser = await chromium.connectOverCDP(cdpUrl, { timeout: 15000 });
            const ctx = browser.contexts()[0];
            if (!ctx) {
              await browser.close().catch(() => {});
              forceKillProcessTree(child);
              throw new Error('Contexto padrão do navegador não disponível após conexão CDP.');
            }

            launchedBrowser = browser;
            launchedProcess = child;
            launched = ctx;
            log?.('success', `Navegador iniciado em modo padrão seguro (${candidate.label}).`);
            break;
          }

          log?.('info', `Iniciando navegador persistente via ${candidate.label}...`);
          launched = await chromium.launchPersistentContext(profileDir, {
            headless: false,
            chromiumSandbox: true,
            viewport: null,
            acceptDownloads: true,
            channel: candidate.channel,
            args: ['--window-size=1280,900'],
          });
          log?.('success', `Navegador iniciado (${candidate.label}).`);
          break;
        } catch (error) {
          lastError = error;
          if (isProfileLockError(error)) {
            throw new Error(
              'O perfil do navegador Google Flow já está em uso por outra janela. Feche a janela aberta do Chrome/Edge deste perfil e tente novamente.'
            );
          }
          if (customExec.length > 0) {
            throw new Error(
              `Falha ao iniciar o executável configurado (${customExec}): ${
                error instanceof Error ? error.message : String(error)
              }`
            );
          }
          if (!isExecutableMissingError(error)) {
            log?.(
              'warn',
              `Tentativa com ${candidate.label} falhou: ${
                error instanceof Error ? error.message : String(error)
              }`
            );
          }
        }
      }

      if (!launched) {
        const detail = lastError instanceof Error ? ` Detalhe: ${lastError.message}` : '';
        throw new Error(
          `Nenhum navegador compatível (Google Chrome, Microsoft Edge ou Chromium) foi encontrado neste computador. Instale o Google Chrome ou informe o caminho do executável em Configurações.${detail}`
        );
      }

      this.browser = launchedBrowser;
      this.browserProcess = launchedProcess;
      this.context = launched;
      this.visible = !options?.startMinimized;
      this.closeNotified = false;

      const handleClosed = () => {
        if (this.closeNotified) return;
        this.closeNotified = true;
        this.browser = null;
        this.browserProcess = null;
        this.context = null;
        this.page = null;
        this.visible = false;
        this.options.onBrowserClosed?.();
      };

      if (launchedBrowser) {
        launchedBrowser.on('disconnected', handleClosed);
      } else {
        launched.on('close', handleClosed);
      }
      if (launchedProcess) {
        launchedProcess.once('exit', handleClosed);
      }
    }

    const page = await this.ensurePage();

    if (options?.startMinimized) {
      await this.hideWindow();
    } else {
      this.visible = true;
    }

    if (options?.navigateToFlow !== false) {
      const currentUrl = page.url();
      const shouldNavigate =
        !currentUrl || currentUrl === 'about:blank' || !this.isOnFlowOrigin(currentUrl, targetUrl);

      if (shouldNavigate) {
        log?.('info', `Abrindo Google Flow em ${targetUrl}...`);
        await page.goto(targetUrl, {
          waitUntil: 'domcontentloaded',
          timeout: config.timeouts.navigationMs,
        });
        await abortableSleep(1500, options?.signal);
      }
    }
  }

  async showWindow(): Promise<void> {
    if (!this.context) return;
    const page = await this.ensurePage();
    await this.setWindowState(page, 'normal');
    await page.bringToFront().catch(() => {});
    this.visible = true;
  }

  async hideWindow(): Promise<void> {
    if (!this.context) return;
    const page = await this.ensurePage();
    await this.setWindowState(page, 'minimized');
    this.visible = false;
  }

  async checkSessionAndChallenge(configOverride?: FlowSelectorsConfig): Promise<FlowSessionStatus> {
    if (!this.context) return 'signed_out';
    const page = await this.ensurePage();
    const config = configOverride ?? (await this.loadSelectorsConfig());

    // 1. Check CAPTCHA / human verification FIRST (never attempt to bypass or interact with it).
    for (const selector of config.auth.captchaSelectors) {
      if (await this.isSelectorVisible(page, selector, 400)) {
        return 'captcha';
      }
    }

    // 2. Check signed-out URL patterns (Google Sign-in / challenge / consent).
    const currentUrl = page.url().toLowerCase();
    for (const pattern of config.auth.signedOutUrlPatterns) {
      if (currentUrl.includes(pattern.toLowerCase())) {
        return 'signed_out';
      }
    }

    // 3. Check clear signed-in signals (Google account avatar, SignOutOptions, or active workspace).
    const signedInSelectors =
      config.auth.signedInSelectors && config.auth.signedInSelectors.length > 0
        ? config.auth.signedInSelectors
        : [
            "[aria-label*='Conta do Google' i]",
            "[aria-label*='Google Account' i]",
            "a[href*='SignOutOptions']",
          ];

    const isSignedIn =
      (await this.findFirstVisibleLocator(page, signedInSelectors, 400)) !== null ||
      (await this.findFirstVisibleLocator(page, config.workspace.promptTextarea, 400)) !== null ||
      (await this.findFirstVisibleLocator(page, config.workspace.newProjectButton, 300)) !== null;

    if (isSignedIn) {
      return 'ok';
    }

    // 4. Only check explicit sign-in buttons/links when no signed-in signal is visible.
    for (const selector of config.auth.signedOutSelectors) {
      if (await this.isSelectorVisible(page, selector, 350)) {
        return 'signed_out';
      }
    }

    return 'ok';
  }

  async generateImage(params: GenerateImageParams): Promise<GenerateImageResult> {
    const { baseModelPath, realPhotoPath, prompt, signal, onLog } = params;
    throwIfAborted(signal);

    // Verify local image paths exist before touching browser UI.
    await fs.access(baseModelPath).catch(() => {
      throw new Error(`Imagem da modelo base não encontrada: ${baseModelPath}`);
    });
    await fs.access(realPhotoPath).catch(() => {
      throw new Error(`Foto real do produto não encontrada: ${realPhotoPath}`);
    });

    const config = await this.loadSelectorsConfig();
    const targetUrl = this.resolveTargetFlowUrl(config);

    if (!this.context) {
      await this.open({ startMinimized: false, navigateToFlow: true, signal, onLog });
    }

    const page = await this.ensurePage();

    if (!page.url() || page.url() === 'about:blank' || !this.isOnFlowOrigin(page.url(), targetUrl)) {
      onLog?.('info', `Navegando para o Google Flow (${targetUrl})...`);
      await page.goto(targetUrl, {
        waitUntil: 'domcontentloaded',
        timeout: config.timeouts.navigationMs,
      });
      await abortableSleep(1500, signal);
    }

    await this.assertSessionReady(config);

    // Dismiss onboarding / announcement / cookie pop-ups on Flow home screen safely
    // (never touches sign-in, password, or CAPTCHA dialogs).
    await this.dismissPopups(page, config, onLog, signal);

    // Open New Project if prompt input isn't visible yet.
    const promptReady = await this.findFirstVisibleLocator(
      page,
      config.workspace.promptTextarea,
      1500
    );
    if (!promptReady) {
      const newProjectBtn = await this.findFirstVisibleLocator(
        page,
        config.workspace.newProjectButton,
        Math.min(6000, config.timeouts.elementMs)
      );
      if (newProjectBtn) {
        onLog?.('info', 'Abrindo novo projeto no Google Flow...');
        await newProjectBtn.click({ timeout: config.timeouts.elementMs });
        await abortableSleep(1800, signal);
        await this.assertSessionReady(config);
        await this.dismissPopups(page, config, onLog, signal);
      } else {
        await this.logDomDiagnostics(page, onLog, 'Tela inicial sem campo de prompt ou botão Novo Projeto');
      }
    }

    // Try selecting "Images" tab.
    await this.tryClickFirstVisible(page, config.workspace.modeTabImage, {
      timeoutMs: 2500,
      skipIfActive: true,
      onClicked: () => onLog?.('info', 'Aba de Imagens selecionada.'),
    });

    // Select desired image model (default: Nano Banana 2.1 — higher quota & 14 refs).
    const desiredModel = params.imageModel ?? 'Nano Banana 2.1';
    const modelOptionSelectors =
      desiredModel === 'Nano Banana 3'
        ? config.workspace.modelOptionNanoBanana3
        : desiredModel === 'Nano Banana 2'
          ? (config.workspace.modelOptionNanoBanana2 &&
            config.workspace.modelOptionNanoBanana2.length > 0
              ? config.workspace.modelOptionNanoBanana2
              : ["[role='option']:has-text('Nano Banana 2')", "button:has-text('Nano Banana 2')"])
          : (config.workspace.modelOptionNanoBanana21 &&
            config.workspace.modelOptionNanoBanana21.length > 0
              ? config.workspace.modelOptionNanoBanana21
              : [
                  "[role='option']:has-text('Nano Banana 2.1')",
                  "button:has-text('Nano Banana 2.1')",
                ]);

    await this.trySelectOption(
      page,
      config.workspace.modelSelectorTrigger,
      modelOptionSelectors,
      desiredModel.toLowerCase(),
      signal,
      () => onLog?.('info', `Modelo ${desiredModel} selecionado.`)
    );

    // Try selecting 9:16 aspect ratio.
    await this.trySelectOption(
      page,
      config.workspace.aspectRatioTrigger,
      config.workspace.aspectRatio916Option,
      '9:16',
      signal,
      () => onLog?.('info', 'Proporção 9:16 selecionada.')
    );

    // Optimize daily image quota by setting outputs per prompt (default: 1x).
    const desiredOutputs = params.outputsPerPrompt ?? 1;
    await this.trySelectOutputsCount(page, config, desiredOutputs, signal, onLog);
    await this.dismissOpenOverlays(page, signal);

    throwIfAborted(signal);
    await this.assertSessionReady(config);

    // Attach [baseModelPath, realPhotoPath] in exact order.
    onLog?.(
      'info',
      `Anexando referências na ordem exata: [1] ${path.basename(baseModelPath)} -> [2] ${path.basename(realPhotoPath)}...`
    );
    await this.attachReferenceImages(page, config, baseModelPath, realPhotoPath, signal, onLog);

    // Fill prompt text first.
    onLog?.('info', 'Preenchendo prompt de imagem no Google Flow...');
    await this.fillPrompt(page, config, prompt, signal, onLog);

    // Wait briefly so attached reference thumbnails finish rendering, THEN snapshot existing srcs.
    await abortableSleep(900, signal);
    const existingImageSrcs = await this.collectResultImageSrcs(page, config);
    const existingErrors = await this.collectErrorBannerTexts(page, config);

    throwIfAborted(signal);
    await this.assertSessionReady(config);

    // Click Generate button (strictly skip disabled chips like "Generate 2 images with 🍌 Nano").
    await this.dismissOpenOverlays(page, signal);
    const generateBtn = await this.findFirstVisibleLocator(
      page,
      config.workspace.generateButton,
      config.timeouts.elementMs,
      /images with|with 🍌/i,
      true
    );
    if (!generateBtn) {
      await this.logDomDiagnostics(page, onLog, 'Botão "Gerar" não encontrado');
      throw new Error(
        'Botão "Gerar" não encontrado no Google Flow. Ajuste `workspace.generateButton` em flow-selectors.json.'
      );
    }

    const generateDesc = await generateBtn
      .evaluate((el) => {
        const node = el as unknown as {
          tagName?: string;
          getAttribute?: (name: string) => string | null;
          textContent?: string | null;
        };
        const tag = (node.tagName ?? '').toLowerCase();
        const aria = node.getAttribute?.('aria-label') ?? '';
        const txt = (node.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 30);
        return `<${tag}> "${txt || aria}"`;
      })
      .catch(() => 'botão');
    onLog?.('info', `Disparando geração no Google Flow (${generateDesc})...`);
    await generateBtn.click({ timeout: config.timeouts.elementMs });

    // Poll until a new result image finishes loading (or timeout / error / auth / abort).
    const winner = await this.waitForGeneratedImage(
      page,
      config,
      existingImageSrcs,
      existingErrors,
      signal,
      onLog
    );

    onLog?.('info', 'Imagem gerada detectada. Baixando resultado...');
    const downloaded = await this.downloadResultBuffer(page, config, winner, signal, onLog);

    if (downloaded.buffer.length === 0) {
      throw new Error('A imagem baixada do Google Flow veio vazia.');
    }

    return downloaded;
  }

  async close(): Promise<void> {
    if (this.closingPromise) {
      await this.closingPromise;
      return;
    }

    const browser = this.browser;
    const child = this.browserProcess;
    const ctx = this.context;
    const activePage = this.page;
    this.browser = null;
    this.browserProcess = null;
    this.context = null;
    this.page = null;
    this.visible = false;

    if (!ctx && !browser && !child) return;

    this.closingPromise = (async () => {
      try {
        if (browser && ctx) {
          // Ask Chrome to close gracefully via CDP so cookies/session flush to disk.
          try {
            const page = activePage && !activePage.isClosed() ? activePage : ctx.pages()[0];
            if (page) {
              const cdp = await ctx.newCDPSession(page);
              await cdp.send('Browser.close').catch(() => {});
              await cdp.detach().catch(() => {});
            }
          } catch {
            // Ignore CDP close errors.
          }
          await browser.close().catch(() => {});
        } else if (ctx) {
          await ctx.close().catch(() => {});
        }

        if (child) {
          const exited = await waitForProcessExit(child, 2500);
          if (!exited) {
            forceKillProcessTree(child);
            await waitForProcessExit(child, 1500);
          }
        }
      } finally {
        this.closingPromise = null;
      }
    })();

    await this.closingPromise;
  }

  async dispose(): Promise<void> {
    await this.close();
  }

  private resolveTargetFlowUrl(config: FlowSelectorsConfig): string {
    const configured = this.options.getFlowUrl().trim();
    return configured.length > 0 ? configured : config.flowUrl;
  }

  private isOnFlowOrigin(currentUrl: string, targetUrl: string): boolean {
    const cur = normalizeUrlOriginAndPath(currentUrl);
    const tgt = normalizeUrlOriginAndPath(targetUrl);
    if (!cur || !tgt) return false;
    if (cur.origin === tgt.origin) return true;
    // labs.google/fx/tools/flow redirects to flow.google.com — treat both as the same Flow app.
    const flowHosts = ['https://flow.google.com', 'https://labs.google'];
    return flowHosts.includes(cur.origin) && flowHosts.includes(tgt.origin);
  }

  private async ensurePage(): Promise<Page> {
    if (!this.context) {
      throw new Error('Navegador do Google Flow não está aberto.');
    }

    if (this.page && !this.page.isClosed()) {
      return this.page;
    }

    const existingPages = this.context.pages().filter((p) => !p.isClosed());
    if (existingPages.length > 0) {
      this.page = existingPages[0];
      return this.page;
    }

    this.page = await this.context.newPage();
    return this.page;
  }

  private async setWindowState(page: Page, windowState: 'minimized' | 'normal'): Promise<void> {
    if (!this.context) return;
    let cdp: CDPSession | null = null;
    try {
      cdp = await this.context.newCDPSession(page);
      const result = (await cdp.send('Browser.getWindowForTarget')) as { windowId?: number };
      if (typeof result.windowId === 'number') {
        await cdp.send('Browser.setWindowBounds', {
          windowId: result.windowId,
          bounds: { windowState },
        });
      }
    } catch {
      // Some Chromium targets restrict CDP window bounds; fallback handled by caller.
    } finally {
      if (cdp) {
        await cdp.detach().catch(() => {});
      }
    }
  }

  private async assertSessionReady(config: FlowSelectorsConfig): Promise<void> {
    let status = await this.checkSessionAndChallenge(config);
    if (status === 'signed_out') {
      // Allow Flow SPA a brief moment to hydrate avatar/composer before declaring signed_out.
      await new Promise((resolve) => setTimeout(resolve, 2500));
      status = await this.checkSessionAndChallenge(config);
    }
    if (status === 'signed_out' || status === 'captcha') {
      throw new FlowAuthRequiredError(status);
    }
  }

  private async isAuthLikeDialogVisible(page: Page): Promise<boolean> {
    try {
      return (await page.evaluate(
        `(() => {
          const regex = /sign\\s*in|fazer\\s*login|log\\s*in|verify\\s*you\\s*are\\s*human|verifique\\s*que\\s*você|captcha|password|senha|two-step|2-step/i;
          const dialogs = Array.from(document.querySelectorAll("[role='dialog'], [aria-modal='true']"));
          return dialogs.some((el) => {
            const style = window.getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden') return false;
            const text = (el.textContent || '').slice(0, 800);
            return regex.test(text);
          });
        })()`
      )) as boolean;
    } catch {
      return false;
    }
  }

  private async dismissOpenOverlays(page: Page, signal?: AbortSignal): Promise<void> {
    if (await this.isAuthLikeDialogVisible(page)) return;
    for (let i = 0; i < 3; i += 1) {
      const hasOverlay = (await page
        .evaluate(
          `(() => {
            const selectors = [
              '.cdk-overlay-backdrop-showing',
              '.mat-mdc-menu-panel',
              "[role='menu']",
              "button[aria-haspopup='menu'][aria-expanded='true']"
            ];
            return selectors.some((s) => {
              const els = document.querySelectorAll(s);
              return Array.from(els).some((el) => {
                const r = el.getBoundingClientRect();
                const st = window.getComputedStyle(el);
                return r.width > 0 && r.height > 0 && st.display !== 'none' && st.visibility !== 'hidden';
              });
            });
          })()`
        )
        .catch(() => false)) as boolean;

      if (!hasOverlay) return;
      await page.keyboard.press('Escape').catch(() => {});
      await abortableSleep(280, signal);
    }
  }

  private async dismissPopups(
    page: Page,
    config: FlowSelectorsConfig,
    onLog?: (level: FlowLogLevel, message: string) => void,
    signal?: AbortSignal
  ): Promise<void> {
    const selectors = config.workspace.dismissPopupButtons;
    if (selectors.length === 0) return;

    const maxPasses = 5;
    for (let pass = 0; pass < maxPasses; pass += 1) {
      throwIfAborted(signal);
      if (await this.isAuthLikeDialogVisible(page)) {
        return;
      }

      let clicked = false;
      for (const selector of selectors) {
        try {
          const group = page.locator(selector);
          const count = Math.min(await group.count(), 10);
          let loc: Locator | null = null;
          for (let i = 0; i < count; i += 1) {
            const candidate = group.nth(i);
            if (await candidate.isVisible({ timeout: 150 }).catch(() => false)) {
              loc = candidate;
              break;
            }
          }
          if (loc) {
            const aria = (await loc.getAttribute('aria-label').catch(() => null)) ?? '';
            const inner = ((await loc.innerText().catch(() => '')) || '').trim();
            const label = (aria || inner || selector).slice(0, 40);
            // Never dismiss uploaded reference chips or prompt-clear controls!
            if (/remover|apagar|delete|remove|limpar|clear/i.test(`${aria} ${inner}`)) {
              continue;
            }
            await loc.click({ timeout: 2500 });
            onLog?.('info', `Pop-up/modal inicial fechado: "${label}".`);
            clicked = true;
            await abortableSleep(650, signal);
            break;
          }
        } catch (error) {
          if (error instanceof FlowAbortError) throw error;
          // Try next selector.
        }
      }

      if (!clicked) {
        // One gentle Escape if a non-auth modal overlay is still blocking the screen.
        const hasOpenDialog = await page
          .locator("[role='dialog']:visible, [aria-modal='true']:visible")
          .count()
          .catch(() => 0);
        if (hasOpenDialog > 0 && pass === 0 && !(await this.isAuthLikeDialogVisible(page))) {
          await page.keyboard.press('Escape').catch(() => {});
          onLog?.('info', 'Tecla Esc enviada para tentar fechar pop-up inicial do Google Flow.');
          await abortableSleep(500, signal);
          continue;
        }
        break;
      }
    }
  }

  private async logDomDiagnostics(
    page: Page,
    onLog: ((level: FlowLogLevel, message: string) => void) | undefined,
    reason: string
  ): Promise<void> {
    if (!onLog) return;
    try {
      const info = await page.evaluate(
        `(() => {
          const isVisible = (el) => {
            const rect = el.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) return false;
            const style = window.getComputedStyle(el);
            return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
          };
          const dialogs = Array.from(document.querySelectorAll("[role='dialog'], [aria-modal='true']"))
            .filter(isVisible)
            .map((d) => {
              const heading = d.querySelector('h1, h2, h3, [role="heading"]');
              return (heading && heading.textContent ? heading.textContent : d.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 80);
            })
            .filter(Boolean)
            .slice(0, 3);
          const buttons = Array.from(document.querySelectorAll('button, [role="button"], a'))
            .filter(isVisible)
            .map((b) => {
              const text = (b.textContent || '').trim().replace(/\\s+/g, ' ');
              const aria = (b.getAttribute('aria-label') || '').trim();
              return (text || aria).slice(0, 40);
            })
            .filter(Boolean);
          return {
            url: window.location.href,
            title: document.title,
            dialogs,
            buttons: Array.from(new Set(buttons)).slice(0, 14),
          };
        })()`
      ) as { url: string; title: string; dialogs: string[]; buttons: string[] };

      onLog('warn', `Diagnóstico Flow (${reason}): URL=${info.url} | Título="${info.title}"`);
      if (info.dialogs.length > 0) {
        onLog('warn', `Pop-ups/diálogos abertos: ${info.dialogs.join(' || ')}`);
      }
      if (info.buttons.length > 0) {
        onLog('warn', `Botões visíveis: ${info.buttons.join(' | ')}`);
      }
    } catch {
      // Best-effort diagnostics only.
    }
  }

  private async isSelectorVisible(page: Page, selector: string, timeoutMs: number): Promise<boolean> {
    try {
      const loc = page.locator(selector);
      const count = Math.min(await loc.count(), 10);
      for (let i = 0; i < count; i += 1) {
        if (await loc.nth(i).isVisible({ timeout: Math.min(250, timeoutMs) }).catch(() => false)) {
          return true;
        }
      }
      return false;
    } catch {
      return false;
    }
  }

  private async findFirstVisibleLocator(
    page: Page,
    selectors: string[],
    totalTimeoutMs: number,
    excludeTextPattern?: RegExp,
    requireEnabled = false
  ): Promise<Locator | null> {
    if (selectors.length === 0) return null;
    const deadline = Date.now() + Math.max(250, totalTimeoutMs);

    while (true) {
      for (const selector of selectors) {
        try {
          const locator = page.locator(selector);
          const count = Math.min(await locator.count(), 15);
          for (let i = 0; i < count; i += 1) {
            const candidate = locator.nth(i);
            if (!(await candidate.isVisible({ timeout: 150 }).catch(() => false))) {
              continue;
            }
            if (requireEnabled && !(await candidate.isEnabled().catch(() => false))) {
              continue;
            }
            if (excludeTextPattern) {
              const info = await candidate
                .evaluate((el) => {
                  const n = el as unknown as {
                    textContent?: string | null;
                    getAttribute?: (k: string) => string | null;
                  };
                  return `${n.getAttribute?.('aria-label') ?? ''} ${n.textContent ?? ''}`;
                })
                .catch(() => '');
              if (excludeTextPattern.test(info)) {
                continue;
              }
            }
            return candidate;
          }
        } catch {
          // Try next candidate selector.
        }
      }

      if (Date.now() >= deadline) {
        return null;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  private async findFirstAttachedLocator(page: Page, selectors: string[]): Promise<Locator | null> {
    for (const selector of selectors) {
      try {
        const locator = page.locator(selector).first();
        if ((await locator.count()) > 0) {
          return locator;
        }
      } catch {
        // Ignore invalid or detached selector.
      }
    }
    return null;
  }

  private async tryClickFirstVisible(
    page: Page,
    selectors: string[],
    options: { timeoutMs: number; skipIfActive?: boolean; onClicked?: () => void }
  ): Promise<boolean> {
    const loc = await this.findFirstVisibleLocator(page, selectors, options.timeoutMs);
    if (!loc) return false;

    try {
      if (options.skipIfActive) {
        const selected = await loc.getAttribute('aria-selected').catch(() => null);
        const pressed = await loc.getAttribute('aria-pressed').catch(() => null);
        if (selected === 'true' || pressed === 'true') {
          return true;
        }
      }
      await loc.click({ timeout: options.timeoutMs });
      options.onClicked?.();
      return true;
    } catch {
      return false;
    }
  }

  private async trySelectOutputsCount(
    page: Page,
    config: FlowSelectorsConfig,
    desiredCount: 1 | 2 | 4,
    signal: AbortSignal | undefined,
    onLog?: (level: FlowLogLevel, message: string) => void
  ): Promise<void> {
    const label = `x${desiredCount}`;
    const optionSelectors =
      desiredCount === 1
        ? config.workspace.outputsOption1 ?? []
        : desiredCount === 2
          ? config.workspace.outputsOption2 ?? []
          : config.workspace.outputsOption4 ?? [];
    const triggerSelectors = config.workspace.outputsTrigger ?? [];

    if (optionSelectors.length === 0) return;

    try {
      // Case 1: Option toggle (e.g. x1 / x2 / x4) is already directly visible.
      const direct = await this.findFirstVisibleLocator(page, optionSelectors, 600, undefined, true);
      if (direct) {
        const pressed = await direct.getAttribute('aria-pressed').catch(() => null);
        const selected = await direct.getAttribute('aria-selected').catch(() => null);
        const checked = await direct.getAttribute('aria-checked').catch(() => null);
        if (pressed !== 'true' && selected !== 'true' && checked !== 'true') {
          await direct.click({ timeout: 2500 });
          await abortableSleep(250, signal);
          onLog?.('info', `Quantidade por prompt ajustada para ${label} (otimizando cota diária).`);
        }
        return;
      }

      // Case 2: Open settings / outputs menu and select x1 / x2 / x4.
      if (triggerSelectors.length === 0) return;
      const trigger = await this.findFirstVisibleLocator(page, triggerSelectors, 1200, undefined, true);
      if (!trigger) return;

      const currentText = ((await trigger.innerText().catch(() => '')) || '').toLowerCase().trim();
      if (currentText === label || currentText === `${desiredCount}x`) {
        return;
      }

      await trigger.click({ timeout: 2500 });
      await abortableSleep(350, signal);

      const option = await this.findFirstVisibleLocator(page, optionSelectors, 1800, undefined, true);
      if (option) {
        await option.click({ timeout: 2500 });
        await abortableSleep(250, signal);
        onLog?.('info', `Quantidade por prompt ajustada para ${label} (otimizando cota diária).`);
      }
      await this.dismissOpenOverlays(page, signal);
    } catch (error) {
      if (error instanceof FlowAbortError) throw error;
      // Optional UI optimization: never block generation if layout differs.
    }
  }

  private async trySelectOption(
    page: Page,
    triggerSelectors: string[],
    optionSelectors: string[],
    expectedActiveText: string,
    signal: AbortSignal | undefined,
    onSelected?: () => void
  ): Promise<void> {
    const trigger = await this.findFirstVisibleLocator(page, triggerSelectors, 2000);
    if (!trigger) return;

    try {
      const currentText = ((await trigger.innerText().catch(() => '')) || '').toLowerCase();
      if (currentText.includes(expectedActiveText.toLowerCase())) {
        return;
      }

      await trigger.click({ timeout: 3000 });
      await abortableSleep(400, signal);

      const option = await this.findFirstVisibleLocator(page, optionSelectors, 2500);
      if (option) {
        await option.click({ timeout: 3000 });
        await abortableSleep(350, signal);
        onSelected?.();
      } else {
        await page.keyboard.press('Escape').catch(() => {});
      }
    } catch (error) {
      if (error instanceof FlowAbortError) throw error;
      // Optional UI selector: continue smoothly if Flow layout differs.
    }
  }

  private async attachReferenceImages(
    page: Page,
    config: FlowSelectorsConfig,
    baseModelPath: string,
    realPhotoPath: string,
    signal?: AbortSignal,
    onLog?: (level: FlowLogLevel, message: string) => void
  ): Promise<void> {
    const filesInOrder = [baseModelPath, realPhotoPath];

    // Strategy A: Direct <input type="file"> already present in DOM.
    const directInput = await this.findFirstAttachedLocator(page, config.workspace.fileInput);
    if (directInput) {
      const supportsMultiple = await directInput
        .evaluate((el) => Boolean((el as unknown as { multiple?: boolean }).multiple))
        .catch(() => false);

      if (supportsMultiple) {
        await directInput.setInputFiles(filesInOrder);
        await abortableSleep(1500, signal);
        return;
      }

      // Single-file input: attach 1st image, wait for UI to accept, then attach 2nd image.
      await directInput.setInputFiles(baseModelPath);
      await abortableSleep(1400, signal);
      throwIfAborted(signal);

      const secondInput = await this.findFirstAttachedLocator(page, config.workspace.fileInput);
      if (secondInput) {
        await secondInput.setInputFiles(realPhotoPath);
        await abortableSleep(1400, signal);
        return;
      }

      // If input disappeared after 1st upload, use attachButton for 2nd image.
      await this.attachViaButtonFileChooser(page, config, [realPhotoPath], signal, onLog);
      return;
    }

    // Strategy B: Click attachButton and handle Playwright filechooser event.
    await this.attachViaButtonFileChooser(page, config, filesInOrder, signal, onLog);
  }

  private async attachViaButtonFileChooser(
    page: Page,
    config: FlowSelectorsConfig,
    files: string[],
    signal?: AbortSignal,
    onLog?: (level: FlowLogLevel, message: string) => void
  ): Promise<void> {
    const remaining = [...files];
    const cdp = await page.context().newCDPSession(page);

    interface CdpFileChooserEvent {
      backendNodeId?: number;
      mode?: 'selectSingle' | 'selectMultiple';
    }

    let pendingChooserResolver: ((event: CdpFileChooserEvent | null) => void) | null = null;
    const onFileChooserOpened = (event: CdpFileChooserEvent) => {
      if (pendingChooserResolver) {
        const resolve = pendingChooserResolver;
        pendingChooserResolver = null;
        resolve(event);
      }
    };

    const waitForCdpChooser = (timeoutMs: number): Promise<CdpFileChooserEvent | null> =>
      new Promise((resolve) => {
        const timer = setTimeout(() => {
          if (pendingChooserResolver === done) {
            pendingChooserResolver = null;
          }
          resolve(null);
        }, timeoutMs);
        const done = (event: CdpFileChooserEvent | null) => {
          clearTimeout(timer);
          resolve(event);
        };
        pendingChooserResolver = done;
      });

    try {
      await cdp.send('Page.enable').catch(() => {});
      // Suppress native OS file dialog completely so uploads happen 100% silently in background.
      await cdp.send('Page.setInterceptFileChooserDialog', { enabled: true });
      cdp.on('Page.fileChooserOpened', onFileChooserOpened);

      while (remaining.length > 0) {
        throwIfAborted(signal);
        // Close any leftover Angular Material menu/backdrop (e.g. from the previous attachment).
        await this.dismissOpenOverlays(page, signal);

        const attachBtn = await this.findFirstVisibleLocator(
          page,
          config.workspace.attachButton,
          config.timeouts.elementMs,
          /biblioteca|library|ferramentas|tools|coleção|collection|destino do projeto|project destination|novo projeto|new project/i,
          true
        );
        if (!attachBtn) {
          await this.logDomDiagnostics(page, onLog, 'Botão de anexar imagem não encontrado');
          throw new Error(
            'Botão de anexar imagem ou input de arquivo não encontrado no Google Flow. Ajuste `workspace.attachButton` / `workspace.fileInput` em flow-selectors.json.'
          );
        }

        const attachDesc = await attachBtn
          .evaluate((el) => {
            const node = el as unknown as {
              tagName?: string;
              getAttribute?: (name: string) => string | null;
              textContent?: string | null;
            };
            const tag = (node.tagName ?? '').toLowerCase();
            const aria = node.getAttribute?.('aria-label') ?? '';
            const txt = (node.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 30);
            return `<${tag}> "${txt || aria}"`;
          })
          .catch(() => 'botão');
        onLog?.('info', `Anexando referência em segundo plano (${attachDesc})...`);

        let chooserPromise = waitForCdpChooser(2500);
        await attachBtn.click({ timeout: config.timeouts.elementMs });
        let chooserEvent = await chooserPromise;

        if (!chooserEvent) {
          const revealedDirect = await this.findFirstAttachedLocator(page, config.workspace.fileInput);
          if (revealedDirect) {
            const supportsMultiple = await revealedDirect
              .evaluate((el) => Boolean((el as unknown as { multiple?: boolean }).multiple))
              .catch(() => false);
            if (supportsMultiple && remaining.length > 1) {
              await revealedDirect.setInputFiles(remaining.splice(0, remaining.length));
            } else {
              const nextFile = remaining.shift();
              if (nextFile) await revealedDirect.setInputFiles(nextFile);
            }
            await abortableSleep(1400, signal);
            await this.dismissOpenOverlays(page, signal);
            continue;
          }

          const menuOption =
            config.workspace.uploadMenuOption.length > 0
              ? await this.findFirstVisibleLocator(page, config.workspace.uploadMenuOption, 2500)
              : null;
          if (menuOption) {
            onLog?.('info', 'Selecionando opção de upload no menu de anexos (sem abrir janela)...');
            chooserPromise = waitForCdpChooser(Math.min(8000, config.timeouts.elementMs));
            await menuOption.click({ timeout: 5000 });
            chooserEvent = await chooserPromise;
          }
        }

        if (chooserEvent && typeof chooserEvent.backendNodeId === 'number') {
          const batch =
            chooserEvent.mode === 'selectMultiple' && remaining.length > 1
              ? remaining.splice(0, remaining.length)
              : [remaining.shift()!];

          await cdp.send('DOM.setFileInputFiles', {
            backendNodeId: chooserEvent.backendNodeId,
            files: batch.map((f) => path.resolve(f)),
          });
          onLog?.(
            'success',
            `Arquivo(s) anexado(s) silenciosamente: ${batch.map((f) => path.basename(f)).join(', ')}.`
          );
          await abortableSleep(1500, signal);
          await this.dismissOpenOverlays(page, signal);
          continue;
        }

        const revealedInput = await this.findFirstAttachedLocator(page, config.workspace.fileInput);
        if (!revealedInput) {
          await this.logDomDiagnostics(page, onLog, 'Menu após clicar em anexar imagem');
          throw new Error(
            'Nenhum seletor de arquivos foi acionado ao clicar em anexar imagem no Google Flow. Ajuste `flow-selectors.json`.'
          );
        }

        const supportsMultiple = await revealedInput
          .evaluate((el) => Boolean((el as unknown as { multiple?: boolean }).multiple))
          .catch(() => false);

        if (supportsMultiple && remaining.length > 1) {
          await revealedInput.setInputFiles(remaining.splice(0, remaining.length));
        } else {
          const nextFile = remaining.shift();
          if (nextFile) {
            await revealedInput.setInputFiles(nextFile);
          }
        }
        await abortableSleep(1400, signal);
      }
    } finally {
      pendingChooserResolver = null;
      cdp.off('Page.fileChooserOpened', onFileChooserOpened);
      await cdp.send('Page.setInterceptFileChooserDialog', { enabled: false }).catch(() => {});
      await cdp.detach().catch(() => {});
    }
  }

  private async fillPrompt(
    page: Page,
    config: FlowSelectorsConfig,
    prompt: string,
    signal?: AbortSignal,
    onLog?: (level: FlowLogLevel, message: string) => void
  ): Promise<void> {
    const promptInput = await this.findFirstVisibleLocator(
      page,
      config.workspace.promptTextarea,
      config.timeouts.elementMs
    );
    if (!promptInput) {
      await this.logDomDiagnostics(page, onLog, 'Campo de prompt não encontrado');
      throw new Error(
        'Campo de prompt não encontrado no Google Flow. Ajuste `workspace.promptTextarea` em flow-selectors.json.'
      );
    }

    throwIfAborted(signal);
    await this.dismissOpenOverlays(page, signal);
    await promptInput.click({ timeout: config.timeouts.elementMs });

    const isContentEditable = await promptInput
      .evaluate((el) => Boolean((el as unknown as { isContentEditable?: boolean }).isContentEditable))
      .catch(() => false);

    try {
      if (isContentEditable) {
        const selectAllShortcut = process.platform === 'darwin' ? 'Meta+A' : 'Control+A';
        await page.keyboard.press(selectAllShortcut);
        await page.keyboard.press('Backspace');
        await promptInput.fill(prompt, { timeout: config.timeouts.elementMs });
      } else {
        await promptInput.fill(prompt, { timeout: config.timeouts.elementMs });
      }
    } catch {
      // Fallback for custom rich-text inputs that reject Playwright fill().
      const selectAllShortcut = process.platform === 'darwin' ? 'Meta+A' : 'Control+A';
      await promptInput.click({ timeout: config.timeouts.elementMs });
      await page.keyboard.press(selectAllShortcut);
      await page.keyboard.press('Backspace');
      await page.keyboard.insertText(prompt);
    }

    await abortableSleep(350, signal);
  }

  private async collectResultImages(
    page: Page,
    config: FlowSelectorsConfig
  ): Promise<ImageCandidate[]> {
    const seen = new Set<string>();
    const results: ImageCandidate[] = [];

    for (const selector of config.workspace.resultImages) {
      try {
        const items = await page.locator(selector).evaluateAll((elements) =>
          elements.map((el) => {
            const img = el as unknown as {
              currentSrc?: string;
              src?: string;
              complete?: boolean;
              naturalWidth?: number;
              naturalHeight?: number;
            };
            return {
              src: img.currentSrc || img.src || '',
              complete: Boolean(img.complete),
              naturalWidth: Number(img.naturalWidth ?? 0),
              naturalHeight: Number(img.naturalHeight ?? 0),
            };
          })
        );

        for (const item of items) {
          if (!item.src || seen.has(item.src)) continue;
          seen.add(item.src);
          results.push(item);
        }
      } catch {
        // Ignore non-matching selector.
      }
    }

    return results;
  }

  private async collectResultImageSrcs(
    page: Page,
    config: FlowSelectorsConfig
  ): Promise<Set<string>> {
    const images = await this.collectResultImages(page, config);
    return new Set(images.map((item) => item.src));
  }

  private async collectErrorBannerTexts(
    page: Page,
    config: FlowSelectorsConfig
  ): Promise<Set<string>> {
    const texts = new Set<string>();
    for (const selector of config.workspace.errorBanner) {
      try {
        const locator = page.locator(selector);
        const count = await locator.count();
        for (let i = 0; i < count; i += 1) {
          const item = locator.nth(i);
          if (await item.isVisible({ timeout: 150 }).catch(() => false)) {
            const text = (await item.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
            if (text.length > 0) {
              texts.add(text);
            }
          }
        }
      } catch {
        // Ignore invalid selector.
      }
    }
    return texts;
  }

  private async isGeneratingActive(page: Page, config: FlowSelectorsConfig): Promise<boolean> {
    for (const selector of config.workspace.generatingIndicators) {
      if (await this.isSelectorVisible(page, selector, 200)) {
        return true;
      }
    }
    return false;
  }

  private async waitForGeneratedImage(
    page: Page,
    config: FlowSelectorsConfig,
    existingImageSrcs: Set<string>,
    existingErrors: Set<string>,
    signal?: AbortSignal,
    onLog?: (level: FlowLogLevel, message: string) => void
  ): Promise<ImageCandidate> {
    const startedAt = Date.now();
    const timeoutMs = config.timeouts.generationMs;
    const pollMs = Math.max(500, config.timeouts.pollIntervalMs);
    let stableCandidateSrc: string | null = null;
    let lastProgressLogAt = startedAt;

    while (Date.now() - startedAt < timeoutMs) {
      throwIfAborted(signal);
      await this.assertSessionReady(config);

      // Check for any newly appeared error banner from Google Flow.
      const currentErrors = await this.collectErrorBannerTexts(page, config);
      for (const errText of currentErrors) {
        if (!existingErrors.has(errText)) {
          if (/limit|limite|quota|reached your|atingiu o limite|try again later|mais tarde/i.test(errText)) {
            throw new Error(
              `Limite/cota atingida no Google Flow (${errText}). Troque o modelo para "Nano Banana 2.1" em Configurações → Google Flow & Navegador.`
            );
          }
          throw new Error(`Google Flow exibiu um erro durante a geração: ${errText}`);
        }
      }

      const generating = await this.isGeneratingActive(page, config);
      const candidates = await this.collectResultImages(page, config);

      // Ignore tiny preview thumbnails (e.g. 288x512, 341x512) and wait >= 4s after click
      // so we never capture an upload echo or grid placeholder as the final image.
      const elapsedMs = Date.now() - startedAt;
      const freshLoaded =
        elapsedMs < 4000
          ? []
          : candidates.filter((img) => {
              if (existingImageSrcs.has(img.src)) return false;
              if (img.src.includes('googleusercontent.com/a/')) return false;
              if (!img.complete) return false;
              const maxSide = Math.max(img.naturalWidth, img.naturalHeight);
              const minSide = Math.min(img.naturalWidth, img.naturalHeight);
              return maxSide >= 600 && minSide >= 400;
            });

      if (freshLoaded.length > 0) {
        const latest = freshLoaded[freshLoaded.length - 1];
        if (!generating || stableCandidateSrc === latest.src) {
          onLog?.(
            'success',
            `Nova imagem detectada (${latest.naturalWidth}×${latest.naturalHeight}).`
          );
          return latest;
        }
        stableCandidateSrc = latest.src;
      } else {
        stableCandidateSrc = null;
      }

      const now = Date.now();
      if (now - lastProgressLogAt >= 15000) {
        const elapsedSec = Math.round((now - startedAt) / 1000);
        onLog?.(
          'info',
          `Aguardando geração da imagem no Google Flow (${elapsedSec}s — imgs=${candidates.length}, novas=${freshLoaded.length}, gerando=${generating ? 'sim' : 'não'})...`
        );
        lastProgressLogAt = now;
      }

      await abortableSleep(pollMs, signal);
    }

    await this.logDomDiagnostics(page, onLog, 'Timeout aguardando nova imagem gerada');
    try {
      const imgSummary = (await page.evaluate(
        `(() => Array.from(document.querySelectorAll('img'))
          .filter((i) => i.naturalWidth >= 120 || i.naturalHeight >= 120)
          .slice(-8)
          .map((i) => {
            const s = i.currentSrc || i.src || '';
            return i.naturalWidth + 'x' + i.naturalHeight + ' ' + s.slice(0, 48);
          }))()`
      )) as string[];
      if (imgSummary.length > 0) {
        onLog?.('warn', `Imagens >=120px visíveis: ${imgSummary.join(' | ')}`);
      }
    } catch {
      // Best-effort diagnostics.
    }

    throw new Error(
      `Tempo esgotado (${Math.round(timeoutMs / 1000)}s) aguardando nova imagem gerada no Google Flow.`
    );
  }

  private async downloadResultBuffer(
    page: Page,
    config: FlowSelectorsConfig,
    winner: ImageCandidate,
    signal?: AbortSignal,
    onLog?: (level: FlowLogLevel, message: string) => void
  ): Promise<GenerateImageResult> {
    throwIfAborted(signal);

    // 1. Preferred: click visible download button and capture Playwright download event.
    const downloadResult = await this.tryDownloadViaButton(page, config, signal);
    if (downloadResult) {
      return downloadResult;
    }

    onLog?.('info', 'Botão de download direto indisponível; extraindo imagem diretamente da página...');

    // 2. Fallback: extract directly from image src (data:, blob:, or authenticated https:).
    const src = winner.src;

    if (src.startsWith('data:image/')) {
      const match = src.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (match) {
        const mime = match[1];
        const buffer = Buffer.from(match[2], 'base64');
        return { buffer, ext: detectImageExtFromBuffer(buffer, mime) };
      }
    }

    if (src.startsWith('blob:')) {
      const extracted = await this.fetchImageInsidePage(page, src);
      if (extracted) return extracted;
    }

    if (src.startsWith('https://') || src.startsWith('http://')) {
      if (this.context) {
        try {
          const response = await this.context.request.get(src, {
            timeout: config.timeouts.navigationMs,
          });
          if (response.ok()) {
            const buffer = Buffer.from(await response.body());
            if (buffer.length > 0) {
              const contentType = response.headers()['content-type'] ?? '';
              return { buffer, ext: detectImageExtFromBuffer(buffer, contentType) };
            }
          }
        } catch {
          // Fall through to in-page fetch.
        }
      }

      const extracted = await this.fetchImageInsidePage(page, src);
      if (extracted) return extracted;
    }

    throw new Error(
      'Não foi possível baixar o arquivo da imagem gerada no Google Flow. Verifique `workspace.downloadButton` e `workspace.resultImages` em flow-selectors.json.'
    );
  }

  private async tryDownloadViaButton(
    page: Page,
    config: FlowSelectorsConfig,
    signal?: AbortSignal
  ): Promise<GenerateImageResult | null> {
    throwIfAborted(signal);

    let buttonToClick: Locator | null = null;
    for (const selector of config.workspace.downloadButton) {
      try {
        const locator = page.locator(selector);
        const count = await locator.count();
        for (let i = count - 1; i >= 0; i -= 1) {
          const candidate = locator.nth(i);
          if (await candidate.isVisible({ timeout: 250 }).catch(() => false)) {
            buttonToClick = candidate;
            break;
          }
        }
        if (buttonToClick) break;
      } catch {
        // Ignore invalid selector.
      }
    }

    if (!buttonToClick) return null;

    let download: Download | null = null;
    try {
      const downloadPromise = page.waitForEvent('download', { timeout: 12000 }).catch(() => null);
      await buttonToClick.click({ timeout: 5000 });
      download = await downloadPromise;
      if (!download) return null;

      const buffer = await this.readDownloadToBuffer(download);
      if (buffer.length > 0) {
        const suggested = download.suggestedFilename();
        return { buffer, ext: detectImageExtFromBuffer(buffer, suggested) };
      }
      return null;
    } catch {
      return null;
    } finally {
      if (download) {
        await download.delete().catch(() => {});
      }
    }
  }

  private async readDownloadToBuffer(download: Download): Promise<Buffer> {
    const stream = await download.createReadStream();
    if (stream) {
      const chunks: Buffer[] = [];
      for await (const chunk of stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
      }
      return Buffer.concat(chunks);
    }

    const filePath = await download.path();
    if (filePath) {
      return fs.readFile(filePath);
    }
    return Buffer.alloc(0);
  }

  private async fetchImageInsidePage(page: Page, url: string): Promise<GenerateImageResult | null> {
    try {
      const payload = await page.evaluate(async (targetUrl: string) => {
        const response = await fetch(targetUrl, { credentials: 'include' });
        if (!response.ok) return null;
        const contentType = response.headers.get('content-type') || '';
        const arrayBuf = await response.arrayBuffer();
        const bytes = Array.from(new Uint8Array(arrayBuf));
        return { contentType, bytes };
      }, url);

      if (!payload || payload.bytes.length === 0) return null;
      const buffer = Buffer.from(payload.bytes);
      return {
        buffer,
        ext: detectImageExtFromBuffer(buffer, payload.contentType),
      };
    } catch {
      return null;
    }
  }
}
