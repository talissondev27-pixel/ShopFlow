import { useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  CheckCircle2,
  Code2,
  Eye,
  EyeOff,
  FolderOpen,
  Globe,
  KeyRound,
  Loader2,
  RefreshCw,
  Save,
  ShieldCheck,
  Sliders,
  Sparkles,
  Terminal,
  Trash2,
  Wand2,
} from 'lucide-react';
import type {
  AppSettings,
  FlowImageModel,
  FlowOutputsPerPrompt,
  QaProvider,
  UpdateState,
  VideoDuration,
} from '@shared/types';
import { Modal } from '../components/Modal';
import type { ToastType } from '../components/Toast';

interface SettingsPageProps {
  settings: AppSettings | null;
  updateState: UpdateState;
  onSettingsUpdated: (settings: AppSettings) => void;
  onUpdateStateChanged: (state: UpdateState) => void;
  onNotify: (type: ToastType, title: string, description?: string) => void;
}

const DEFAULT_AGY_MODELS: Array<{ id: string; label: string }> = [
  { id: 'gemini-4-hydrogen-medium', label: 'Gemini Hydrogen (Medium) — Rápido' },
  { id: 'gemini-4-hydrogen-high', label: 'Gemini Hydrogen (High)' },
  { id: 'gemini-4-neon-medium', label: 'Gemini Neon (Medium)' },
  { id: 'gemini-4-neon-high', label: 'Gemini Neon (High)' },
  { id: 'gemini-helium-medium', label: 'Gemini Helium (Medium)' },
  { id: 'gemini-helium-high', label: 'Gemini Helium (High)' },
];

const GEMINI_MODEL_OPTIONS = [
  { value: 'gemini-2.5-flash', label: 'gemini-2.5-flash (Recomendado — Rápido e preciso)' },
  { value: 'gemini-2.5-pro', label: 'gemini-2.5-pro (Máxima precisão visual)' },
  { value: 'gemini-2.0-flash', label: 'gemini-2.0-flash (Legado / Econômico)' },
];

export function SettingsPage({
  settings,
  updateState,
  onSettingsUpdated,
  onUpdateStateChanged,
  onNotify,
}: SettingsPageProps) {
  // General form fields
  const [rootFolder, setRootFolder] = useState('');
  const [qaProvider, setQaProvider] = useState<QaProvider>('antigravity_cli');
  const [agyExecutablePath, setAgyExecutablePath] = useState('');
  const [agyModel, setAgyModel] = useState('gemini-4-hydrogen-medium');
  const [agyModels, setAgyModels] = useState<Array<{ id: string; label: string }>>(DEFAULT_AGY_MODELS);
  const [loadingAgyModels, setLoadingAgyModels] = useState(false);
  const [testingAgy, setTestingAgy] = useState(false);
  const [agyTestResult, setAgyTestResult] = useState<{
    ok: boolean;
    message: string;
    version?: string;
    executablePath?: string;
  } | null>(null);
  const [geminiModel, setGeminiModel] = useState('gemini-2.5-flash');
  const [maxRetries, setMaxRetries] = useState(2);
  const [defaultVideoDuration, setDefaultVideoDuration] = useState<VideoDuration>(6);
  const [flowUrl, setFlowUrl] = useState('');
  const [flowImageModel, setFlowImageModel] = useState<FlowImageModel>('Nano Banana 2.1');
  const [flowOutputsPerPrompt, setFlowOutputsPerPrompt] = useState<FlowOutputsPerPrompt>(1);
  const [browserExecutablePath, setBrowserExecutablePath] = useState('');
  const [startBrowserMinimized, setStartBrowserMinimized] = useState(false);
  const [autoCheckUpdates, setAutoCheckUpdates] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);

  // API Key state
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [testingKey, setTestingKey] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [confirmClearKey, setConfirmClearKey] = useState(false);

  // Selectors JSON modal
  const [selectorsOpen, setSelectorsOpen] = useState(false);
  const [selectorsPath, setSelectorsPath] = useState('');
  const [selectorsContent, setSelectorsContent] = useState('');
  const [selectorsError, setSelectorsError] = useState<string | null>(null);
  const [loadingSelectors, setLoadingSelectors] = useState(false);
  const [savingSelectors, setSavingSelectors] = useState(false);

  // Auto-update button loading
  const [checkingUpdates, setCheckingUpdates] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setRootFolder(settings.rootFolder);
    setQaProvider(settings.qaProvider);
    setAgyExecutablePath(settings.agyExecutablePath);
    setAgyModel(settings.agyModel);
    setGeminiModel(settings.geminiModel);
    setMaxRetries(settings.maxRetries);
    setDefaultVideoDuration(settings.defaultVideoDuration);
    setFlowUrl(settings.flowUrl);
    setFlowImageModel(settings.flowImageModel);
    setFlowOutputsPerPrompt(settings.flowOutputsPerPrompt);
    setBrowserExecutablePath(settings.browserExecutablePath);
    setStartBrowserMinimized(settings.startBrowserMinimized);
    setAutoCheckUpdates(settings.autoCheckUpdates);
  }, [settings]);

  const isDirty = Boolean(
    settings &&
      (rootFolder !== settings.rootFolder ||
        qaProvider !== settings.qaProvider ||
        agyExecutablePath !== settings.agyExecutablePath ||
        agyModel !== settings.agyModel ||
        geminiModel !== settings.geminiModel ||
        maxRetries !== settings.maxRetries ||
        defaultVideoDuration !== settings.defaultVideoDuration ||
        flowUrl !== settings.flowUrl ||
        flowImageModel !== settings.flowImageModel ||
        flowOutputsPerPrompt !== settings.flowOutputsPerPrompt ||
        browserExecutablePath !== settings.browserExecutablePath ||
        startBrowserMinimized !== settings.startBrowserMinimized ||
        autoCheckUpdates !== settings.autoCheckUpdates)
  );

  async function handlePickRootFolder() {
    try {
      const folder = await window.studioApi.pickFolder('Selecionar pasta raiz do Workspace');
      if (folder) setRootFolder(folder);
    } catch (err) {
      onNotify(
        'error',
        'Erro ao selecionar pasta',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async function handleSaveSettings() {
    setSavingSettings(true);
    try {
      const updated = await window.studioApi.updateSettings({
        rootFolder: rootFolder.trim(),
        qaProvider,
        agyExecutablePath: agyExecutablePath.trim(),
        agyModel: agyModel.trim(),
        geminiModel: geminiModel.trim(),
        maxRetries,
        defaultVideoDuration,
        flowUrl: flowUrl.trim(),
        flowImageModel,
        flowOutputsPerPrompt,
        browserExecutablePath: browserExecutablePath.trim(),
        startBrowserMinimized,
        autoCheckUpdates,
      });
      onSettingsUpdated(updated);
      onNotify('success', 'Configurações salvas');
    } catch (err) {
      onNotify(
        'error',
        'Erro ao salvar configurações',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSaveApiKey() {
    const trimmed = apiKeyInput.trim();
    if (!trimmed) {
      onNotify('warning', 'Digite sua chave da API Gemini');
      return;
    }
    setSavingKey(true);
    setTestResult(null);
    try {
      const res = await window.studioApi.setGeminiApiKey(trimmed);
      if (res.ok) {
        setApiKeyInput('');
        const refreshed = await window.studioApi.getSettings();
        onSettingsUpdated(refreshed);
        onNotify(
          'success',
          'Chave Gemini salva com segurança',
          res.encrypted
            ? 'Protegida via criptografia nativa do Windows (safeStorage).'
            : 'Armazenada nas configurações locais.'
        );
      } else {
        onNotify('error', 'Não foi possível salvar a chave', res.error);
      }
    } catch (err) {
      onNotify(
        'error',
        'Erro ao salvar chave Gemini',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setSavingKey(false);
    }
  }

  async function handleClearApiKey() {
    try {
      const updated = await window.studioApi.clearGeminiApiKey();
      onSettingsUpdated(updated);
      setConfirmClearKey(false);
      setTestResult(null);
      onNotify('info', 'Chave da API Gemini removida');
    } catch (err) {
      onNotify(
        'error',
        'Erro ao remover chave',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async function handleRefreshAgyModels() {
    setLoadingAgyModels(true);
    try {
      const list = await window.studioApi.listAntigravityModels();
      if (list.length > 0) {
        setAgyModels(list);
        onNotify('success', `${list.length} modelos carregados do Antigravity CLI`);
      }
    } catch (err) {
      onNotify(
        'error',
        'Erro ao listar modelos',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setLoadingAgyModels(false);
    }
  }

  async function handleTestAntigravity() {
    setTestingAgy(true);
    setAgyTestResult(null);
    try {
      // Persist any unsaved agy path/model before testing so the backend uses the visible values.
      if (
        settings &&
        (agyExecutablePath.trim() !== settings.agyExecutablePath ||
          agyModel.trim() !== settings.agyModel ||
          qaProvider !== settings.qaProvider)
      ) {
        const updated = await window.studioApi.updateSettings({
          qaProvider,
          agyExecutablePath: agyExecutablePath.trim(),
          agyModel: agyModel.trim(),
        });
        onSettingsUpdated(updated);
      }
      const res = await window.studioApi.testAntigravityConnection();
      setAgyTestResult(res);
      onNotify(
        res.ok ? 'success' : 'error',
        res.ok ? 'Antigravity CLI conectado' : 'Falha ao conectar no agy',
        res.message
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setAgyTestResult({ ok: false, message: msg });
      onNotify('error', 'Erro ao testar Antigravity CLI', msg);
    } finally {
      setTestingAgy(false);
    }
  }

  async function handleTestGemini() {
    setTestingKey(true);
    setTestResult(null);
    try {
      const res = await window.studioApi.testGeminiConnection();
      setTestResult(res);
      onNotify(res.ok ? 'success' : 'error', res.ok ? 'Conexão Gemini OK' : 'Falha na conexão', res.message);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setTestResult({ ok: false, message: msg });
      onNotify('error', 'Erro ao testar conexão Gemini', msg);
    } finally {
      setTestingKey(false);
    }
  }

  async function handleOpenSelectorsModal() {
    setSelectorsOpen(true);
    setLoadingSelectors(true);
    setSelectorsError(null);
    try {
      const res = await window.studioApi.readSelectorsConfig();
      setSelectorsPath(res.path);
      setSelectorsContent(res.content);
    } catch (err) {
      setSelectorsError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingSelectors(false);
    }
  }

  function handleSelectorsChange(val: string) {
    setSelectorsContent(val);
    try {
      JSON.parse(val);
      setSelectorsError(null);
    } catch (err) {
      setSelectorsError(err instanceof Error ? err.message : 'JSON inválido');
    }
  }

  function handleFormatSelectorsJson() {
    try {
      const parsed: unknown = JSON.parse(selectorsContent);
      setSelectorsContent(JSON.stringify(parsed, null, 2));
      setSelectorsError(null);
    } catch (err) {
      setSelectorsError(err instanceof Error ? err.message : 'JSON inválido');
    }
  }

  async function handleSaveSelectors() {
    try {
      JSON.parse(selectorsContent);
    } catch (err) {
      setSelectorsError(err instanceof Error ? err.message : 'JSON inválido');
      return;
    }

    setSavingSelectors(true);
    try {
      const res = await window.studioApi.saveSelectorsConfig(selectorsContent);
      if (res.ok) {
        setSelectorsOpen(false);
        onNotify('success', 'flow-selectors.json salvo com sucesso');
      } else {
        setSelectorsError(res.error ?? 'Erro ao salvar arquivo');
      }
    } catch (err) {
      setSelectorsError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingSelectors(false);
    }
  }

  async function handleCheckUpdates() {
    setCheckingUpdates(true);
    try {
      const state = await window.studioApi.checkForUpdates();
      onUpdateStateChanged(state);
      if (state.status === 'not-available') {
        onNotify('info', 'Você já está na versão mais recente');
      } else if (state.status === 'dev-mode') {
        onNotify('info', 'Modo desenvolvimento', 'Auto-update fica ativo no instalador empacotado.');
      } else if (state.status === 'error') {
        onNotify('error', 'Erro ao verificar atualizações', state.error);
      }
    } catch (err) {
      onNotify(
        'error',
        'Erro ao verificar atualizações',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setCheckingUpdates(false);
    }
  }

  async function handleDownloadUpdate() {
    try {
      const state = await window.studioApi.downloadUpdate();
      onUpdateStateChanged(state);
    } catch (err) {
      onNotify(
        'error',
        'Erro ao baixar atualização',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  const updateStatusLabel: Record<UpdateState['status'], string> = {
    idle: 'Pronto para verificar',
    checking: 'Verificando atualizações...',
    available: `Nova versão disponível: v${updateState.availableVersion ?? ''}`,
    'not-available': 'Aplicativo atualizado',
    downloading: `Baixando atualização (${Math.round(updateState.downloadPercent ?? 0)}%)...`,
    downloaded: `Versão v${updateState.availableVersion ?? ''} pronta para instalar`,
    error: updateState.error ?? 'Falha ao verificar atualizações',
    'dev-mode': 'Executando em modo desenvolvimento (updates desativados)',
  };

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-5 animate-studio-in pb-10">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-zinc-100 tracking-tight">Configurações</h2>
          <p className="text-xs text-zinc-400 mt-1">
            Gerencie pasta do workspace, conexão com o Antigravity CLI (ou API Gemini opcional),
            parâmetros da fila, seletores do Google Flow e atualizações.
          </p>
        </div>

        <button
          type="button"
          disabled={savingSettings || !isDirty}
          onClick={() => void handleSaveSettings()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-white text-xs font-semibold shadow-sm shadow-rose-500/20 disabled:shadow-none transition-colors"
        >
          <Save className="w-3.5 h-3.5" />
          {savingSettings ? 'Salvando...' : 'Salvar Alterações'}
        </button>
      </div>

      {/* 1. Workspace Folder */}
      <section className="studio-card rounded-2xl p-5 space-y-3.5">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
          <FolderOpen className="w-4 h-4 text-amber-400" />
          Workspace Local
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={rootFolder}
            onChange={(e) => setRootFolder(e.target.value)}
            className="flex-1 min-w-[260px] px-3 py-2 rounded-xl text-xs font-mono studio-input"
            placeholder="Pasta raiz onde _BASE_MODELO e os produtos são salvos"
          />
          <button
            type="button"
            onClick={() => void handlePickRootFolder()}
            className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-medium transition-colors"
          >
            Escolher pasta
          </button>
          <button
            type="button"
            disabled={!rootFolder}
            onClick={() => rootFolder && void window.studioApi.openPath(rootFolder)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-xs font-medium transition-colors disabled:opacity-40"
          >
            <FolderOpen className="w-3.5 h-3.5 text-amber-400" />
            Abrir pasta
          </button>
        </div>
        <p className="text-[11px] text-zinc-500">
          Contém <span className="font-mono text-zinc-400">_BASE_MODELO/</span> e uma pasta por
          produto com fotos reais, frames gerados e logs de QA.
        </p>
      </section>

      {/* 2. Visual QA Provider (Antigravity CLI default / Gemini API optional) */}
      <section className="studio-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            {qaProvider === 'antigravity_cli' ? (
              <Terminal className="w-4 h-4 text-rose-400" />
            ) : (
              <KeyRound className="w-4 h-4 text-rose-400" />
            )}
            Inspeção Visual IA (QA)
          </div>

          <div className="inline-flex rounded-xl bg-zinc-950 border border-zinc-800 p-0.5 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setQaProvider('antigravity_cli')}
              className={`px-3 py-1 rounded-lg transition-colors ${
                qaProvider === 'antigravity_cli'
                  ? 'bg-rose-500 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Antigravity CLI (agy)
            </button>
            <button
              type="button"
              onClick={() => setQaProvider('gemini_api')}
              className={`px-3 py-1 rounded-lg transition-colors ${
                qaProvider === 'gemini_api'
                  ? 'bg-rose-500 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Gemini API (chave)
            </button>
          </div>
        </div>

        {qaProvider === 'antigravity_cli' ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-emerald-500/8 border border-emerald-500/25 px-3.5 py-2.5 text-xs text-emerald-200">
              Conectado diretamente ao <span className="font-mono font-semibold">agy</span> CLI
              instalado neste computador — <strong>sem precisar de chave da API Gemini</strong>.
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-zinc-300">Modelo do Antigravity</span>
                  <button
                    type="button"
                    disabled={loadingAgyModels}
                    onClick={() => void handleRefreshAgyModels()}
                    className="inline-flex items-center gap-1 text-[10px] font-medium text-sky-300 hover:text-sky-200 disabled:opacity-50"
                  >
                    {loadingAgyModels ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3 h-3" />
                    )}
                    Carregar via agy models
                  </button>
                </div>
                <select
                  value={agyModels.some((o) => o.id === agyModel) ? agyModel : 'custom'}
                  onChange={(e) => {
                    if (e.target.value !== 'custom') setAgyModel(e.target.value);
                  }}
                  className="w-full px-3 py-2 rounded-xl text-xs studio-input"
                >
                  {agyModels.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                  {!agyModels.some((o) => o.id === agyModel) && (
                    <option value="custom">Customizado: {agyModel}</option>
                  )}
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="text-xs font-medium text-zinc-300">
                  Caminho do executável agy (opcional)
                </span>
                <input
                  type="text"
                  value={agyExecutablePath}
                  onChange={(e) => setAgyExecutablePath(e.target.value)}
                  placeholder="Auto-detectar (PATH / %LOCALAPPDATA%\agy\bin\agy.exe)"
                  className="w-full px-3 py-2 rounded-xl text-xs font-mono studio-input"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={testingAgy}
                onClick={() => void handleTestAntigravity()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 disabled:bg-zinc-900 disabled:text-zinc-600 border border-sky-500/35 text-sky-200 text-xs font-semibold transition-colors"
              >
                {testingAgy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                Testar conexão Antigravity CLI
              </button>
              <span className="text-[11px] text-zinc-500">
                Usa <span className="font-mono text-zinc-400">agy --print --output-format json</span>{' '}
                com leitura direta das imagens.
              </span>
            </div>

            {agyTestResult && (
              <div
                className={`rounded-xl px-3 py-2.5 text-xs border space-y-1 ${
                  agyTestResult.ok
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                }`}
              >
                <div className="font-semibold">{agyTestResult.message}</div>
                {(agyTestResult.version || agyTestResult.executablePath) && (
                  <div className="text-[10px] opacity-80 font-mono">
                    {agyTestResult.version ? `v${agyTestResult.version} · ` : ''}
                    {agyTestResult.executablePath ?? ''}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-300">Chave da API Gemini</span>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                  settings?.hasGeminiApiKey
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                    : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                {settings?.hasGeminiApiKey
                  ? 'Chave configurada (safeStorage)'
                  : 'Chave não configurada'}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              <div className="relative flex-1 min-w-[260px]">
                <input
                  type={showApiKey ? 'text' : 'password'}
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  placeholder={
                    settings?.hasGeminiApiKey
                      ? '•••••••••••••••••••••••• (digite uma nova chave para substituir)'
                      : 'AIzaSy...'
                  }
                  className="w-full pl-3 pr-9 py-2 rounded-xl text-xs font-mono studio-input"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200"
                  aria-label="Mostrar/ocultar chave"
                >
                  {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <button
                type="button"
                disabled={savingKey || !apiKeyInput.trim()}
                onClick={() => void handleSaveApiKey()}
                className="px-3.5 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-white text-xs font-semibold transition-colors"
              >
                {savingKey ? 'Salvando...' : 'Salvar chave'}
              </button>

              <button
                type="button"
                disabled={testingKey || !settings?.hasGeminiApiKey}
                onClick={() => void handleTestGemini()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 disabled:bg-zinc-900 disabled:text-zinc-600 disabled:border-zinc-800 border border-sky-500/35 text-sky-200 text-xs font-semibold transition-colors"
              >
                {testingKey ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                Testar conexão
              </button>

              {settings?.hasGeminiApiKey && (
                <button
                  type="button"
                  onClick={() => setConfirmClearKey(true)}
                  className="p-2 rounded-xl bg-zinc-900 hover:bg-rose-500/15 border border-zinc-800 hover:border-rose-500/35 text-zinc-400 hover:text-rose-300 transition-colors"
                  title="Remover chave armazenada"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>

            {testResult && (
              <div
                className={`rounded-xl px-3 py-2 text-xs border ${
                  testResult.ok
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                }`}
              >
                {testResult.message}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-zinc-800/70">
              <label className="space-y-1.5">
                <span className="text-xs font-medium text-zinc-300">Modelo Gemini para QA</span>
                <select
                  value={
                    GEMINI_MODEL_OPTIONS.some((o) => o.value === geminiModel)
                      ? geminiModel
                      : 'custom'
                  }
                  onChange={(e) => {
                    if (e.target.value !== 'custom') setGeminiModel(e.target.value);
                  }}
                  className="w-full px-3 py-2 rounded-xl text-xs studio-input"
                >
                  {GEMINI_MODEL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                  {!GEMINI_MODEL_OPTIONS.some((o) => o.value === geminiModel) && (
                    <option value="custom">Customizado: {geminiModel}</option>
                  )}
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="text-xs font-medium text-zinc-300">ID exato do modelo (editável)</span>
                <input
                  type="text"
                  value={geminiModel}
                  onChange={(e) => setGeminiModel(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl text-xs font-mono studio-input"
                />
              </label>
            </div>
          </div>
        )}
      </section>

      {/* 3. Pipeline & Video Defaults */}
      <section className="studio-card rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
          <Sliders className="w-4 h-4 text-sky-400" />
          Fila, QA & Vídeo Padrão
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-300">
                Máximo de retries automáticos por job
              </span>
              <span className="px-2 py-0.5 rounded-md bg-rose-500/15 border border-rose-500/30 text-rose-200 text-xs font-mono font-bold">
                {maxRetries}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={5}
              step={1}
              value={maxRetries}
              onChange={(e) => setMaxRetries(Number(e.target.value))}
              className="w-full accent-rose-500"
            />
            <div className="flex justify-between text-[10px] text-zinc-500 font-mono">
              <span>0 (sem retry)</span>
              <span>2 (padrão)</span>
              <span>5 (máximo)</span>
            </div>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-medium text-zinc-300 block">
              Duração padrão dos prompts Veo 3.1
            </span>
            <div className="inline-flex rounded-xl bg-zinc-950 border border-zinc-800 p-1">
              {([6, 8] as VideoDuration[]).map((dur) => (
                <button
                  key={dur}
                  type="button"
                  onClick={() => setDefaultVideoDuration(dur)}
                  className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    defaultVideoDuration === dur
                      ? 'bg-rose-500 text-white'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {dur} segundos
                </button>
              ))}
            </div>
            <p className="text-[11px] text-zinc-500">
              Pode ser alterado individualmente em cada card na aba Prompts Vídeo.
            </p>
          </div>
        </div>
      </section>

      {/* 4. Google Flow & Browser Automation */}
      <section className="studio-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <Globe className="w-4 h-4 text-emerald-400" />
            Google Flow & Navegador
          </div>

          <button
            type="button"
            onClick={() => void handleOpenSelectorsModal()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-xs font-medium transition-colors"
          >
            <Code2 className="w-3.5 h-3.5 text-sky-400" />
            Editar flow-selectors.json
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="space-y-1.5">
            <span className="text-xs font-medium text-zinc-300">Modelo de Imagem (Flow)</span>
            <select
              value={flowImageModel}
              onChange={(e) => setFlowImageModel(e.target.value as FlowImageModel)}
              className="w-full px-3 py-2 rounded-xl text-xs studio-input"
            >
              <option value="Nano Banana 2.1">Nano Banana 2.1 (Mais cota / até 14 refs)</option>
              <option value="Nano Banana 3">Nano Banana 3 (Máximo controle / limite menor)</option>
              <option value="Nano Banana 2">Nano Banana 2 (Legado)</option>
            </select>
          </label>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-zinc-300 block">
              Variações por prompt (cota)
            </span>
            <div className="inline-flex rounded-xl bg-zinc-950 border border-zinc-800 p-1 w-full">
              {([1, 2, 4] as FlowOutputsPerPrompt[]).map((count) => (
                <button
                  key={count}
                  type="button"
                  onClick={() => setFlowOutputsPerPrompt(count)}
                  className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    flowOutputsPerPrompt === count
                      ? 'bg-emerald-500 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {count === 1 ? '1x ★' : `${count}x`}
                </button>
              ))}
            </div>
            <p className="text-[10px] text-zinc-500">
              1x gera 1 frame por job e rende até 4× mais no limite diário.
            </p>
          </div>

          <label className="space-y-1.5">
            <span className="text-xs font-medium text-zinc-300">URL do Google Flow</span>
            <input
              type="url"
              value={flowUrl}
              onChange={(e) => setFlowUrl(e.target.value)}
              placeholder="https://flow.google.com/"
              className="w-full px-3 py-2 rounded-xl text-xs font-mono studio-input"
            />
          </label>

          <label className="space-y-1.5">
            <span className="text-xs font-medium text-zinc-300">
              Executável do navegador (opcional)
            </span>
            <input
              type="text"
              value={browserExecutablePath}
              onChange={(e) => setBrowserExecutablePath(e.target.value)}
              placeholder="Deixe vazio para auto-detectar Chrome ou Edge"
              className="w-full px-3 py-2 rounded-xl text-xs font-mono studio-input"
            />
          </label>
        </div>

        <label className="flex items-center justify-between gap-4 p-3 rounded-xl bg-zinc-950/60 border border-zinc-800/80 cursor-pointer">
          <div>
            <p className="text-xs font-medium text-zinc-200">
              Iniciar navegador minimizado quando já estiver autenticado
            </p>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              Se login ou CAPTCHA for detectado, a janela aparece automaticamente.
            </p>
          </div>
          <input
            type="checkbox"
            checked={startBrowserMinimized}
            onChange={(e) => setStartBrowserMinimized(e.target.checked)}
            className="w-4 h-4 accent-rose-500 rounded shrink-0"
          />
        </label>
      </section>

      {/* 5. Auto-Update */}
      <section className="studio-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
            <RefreshCw className="w-4 h-4 text-rose-400" />
            Atualizações do Aplicativo
          </div>
          <span className="text-xs font-mono text-zinc-400">
            Versão atual: <strong className="text-zinc-100">v{updateState.currentVersion}</strong>
          </span>
        </div>

        <label className="flex items-center justify-between gap-4 p-3 rounded-xl bg-zinc-950/60 border border-zinc-800/80 cursor-pointer">
          <div>
            <p className="text-xs font-medium text-zinc-200">
              Verificar atualizações automaticamente ao abrir
            </p>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              Status atual: <span className="text-zinc-300">{updateStatusLabel[updateState.status]}</span>
            </p>
          </div>
          <input
            type="checkbox"
            checked={autoCheckUpdates}
            onChange={(e) => setAutoCheckUpdates(e.target.checked)}
            className="w-4 h-4 accent-rose-500 rounded shrink-0"
          />
        </label>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={checkingUpdates || updateState.status === 'checking' || updateState.status === 'downloading'}
            onClick={() => void handleCheckUpdates()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-50 text-zinc-100 text-xs font-medium transition-colors"
          >
            {checkingUpdates || updateState.status === 'checking' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" />
            )}
            Verificar atualizações
          </button>

          {updateState.status === 'available' && (
            <button
              type="button"
              onClick={() => void handleDownloadUpdate()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold transition-colors"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
              Baixar v{updateState.availableVersion}
            </button>
          )}

          {updateState.status === 'downloaded' && (
            <button
              type="button"
              onClick={() => void window.studioApi.installUpdate()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-semibold transition-colors"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Atualizar e reiniciar
            </button>
          )}
        </div>
      </section>

      {/* Confirm Clear Gemini API Key Modal */}
      <Modal
        open={confirmClearKey}
        onClose={() => setConfirmClearKey(false)}
        title="Remover chave da API Gemini?"
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setConfirmClearKey(false)}
              className="px-3.5 py-2 rounded-xl text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => void handleClearApiKey()}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-rose-500 hover:bg-rose-400 text-white transition-colors"
            >
              Remover chave
            </button>
          </>
        }
      >
        <p className="text-xs text-zinc-300 leading-relaxed">
          O provedor Gemini API ficará indisponível até que você cadastre uma nova chave. Você pode
          continuar usando o <strong>Antigravity CLI (agy)</strong> sem chave de API.
        </p>
      </Modal>

      {/* Selectors JSON Editor Modal */}
      <Modal
        open={selectorsOpen}
        onClose={() => setSelectorsOpen(false)}
        title="Editor de Seletores — flow-selectors.json"
        subtitle={selectorsPath || settings?.selectorsFilePath}
        size="xl"
        footer={
          <>
            <button
              type="button"
              onClick={handleFormatSelectorsJson}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium mr-auto transition-colors"
            >
              <Wand2 className="w-3.5 h-3.5 text-sky-400" />
              Formatar JSON
            </button>
            <button
              type="button"
              onClick={() => setSelectorsOpen(false)}
              className="px-3.5 py-2 rounded-xl text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={savingSelectors || Boolean(selectorsError) || loadingSelectors}
              onClick={() => void handleSaveSelectors()}
              className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-white text-xs font-semibold transition-colors"
            >
              {savingSelectors ? 'Salvando...' : 'Salvar Seletores'}
            </button>
          </>
        }
      >
        {loadingSelectors ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-zinc-400">
            <Loader2 className="w-4 h-4 animate-spin" />
            Carregando flow-selectors.json...
          </div>
        ) : (
          <div className="space-y-3">
            {selectorsError && (
              <div className="rounded-xl bg-rose-500/12 border border-rose-500/35 px-3 py-2 text-xs text-rose-200 font-mono">
                JSON inválido: {selectorsError}
              </div>
            )}
            <textarea
              rows={18}
              spellCheck={false}
              value={selectorsContent}
              onChange={(e) => handleSelectorsChange(e.target.value)}
              className="w-full px-3.5 py-3 rounded-xl text-xs font-mono leading-relaxed studio-input resize-y"
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
