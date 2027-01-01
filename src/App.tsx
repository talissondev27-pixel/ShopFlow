import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Loader2, Sparkles } from 'lucide-react';
import type {
  AppSettings,
  AutoEditorProgress,
  BaseModelMetadata,
  ExtractFormatProgress,
  FlowWorkerState,
  FormatSummary,
  ProductProject,
  ProductSummary,
  UpdateState,
} from '@shared/types';
import { Modal } from './components/Modal';
import { Sidebar, type NavView } from './components/Sidebar';
import { ToastStack, type ToastItem, type ToastType } from './components/Toast';
import { UpdateBanner } from './components/UpdateBanner';
import { AutoEditorPage } from './pages/AutoEditorPage';
import { FormatsPage } from './pages/FormatsPage';
import { ModelsPage } from './pages/ModelsPage';
import { NewProductPage } from './pages/NewProductPage';
import { PromptGeneratorPage } from './pages/PromptGeneratorPage';
import { QueuePage } from './pages/QueuePage';
import { ReviewPage } from './pages/ReviewPage';
import { SettingsPage } from './pages/SettingsPage';
import { VideoPromptsPage } from './pages/VideoPromptsPage';

const DEFAULT_WORKER_STATE: FlowWorkerState = {
  status: 'idle',
  browserOpen: false,
  browserVisible: false,
  activeProjectSlug: null,
  activeJobId: null,
  authMessage: null,
  lastError: null,
  logs: [],
};

const DEFAULT_UPDATE_STATE: UpdateState = {
  status: 'idle',
  currentVersion: '0.1.0',
};

function collectProjectRelativePaths(project: ProductProject): string[] {
  const paths = new Set<string>();
  for (const photo of project.photos) {
    if (photo.relativePath) paths.add(photo.relativePath);
  }
  for (const job of project.jobs) {
    if (job.realPhotoPath) paths.add(job.realPhotoPath);
    if (job.generatedFramePath) paths.add(job.generatedFramePath);
    for (const attempt of job.attempts) {
      if (attempt.generatedFramePath) paths.add(attempt.generatedFramePath);
    }
  }
  return Array.from(paths);
}

export function App() {
  const hasApi = typeof window !== 'undefined' && Boolean(window.studioApi);

  const [booting, setBooting] = useState(true);
  const [appVersion, setAppVersion] = useState('0.3.0');
  const [activeView, setActiveView] = useState<NavView>('formats');
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [baseModel, setBaseModel] = useState<BaseModelMetadata | null>(null);
  const [formats, setFormats] = useState<FormatSummary[]>([]);
  const [preselectedFormatSlug, setPreselectedFormatSlug] = useState<string | null>(null);
  const [extractProgress, setExtractProgress] = useState<ExtractFormatProgress | null>(null);
  const [editorProgress, setEditorProgress] = useState<AutoEditorProgress | null>(null);
  const [products, setProducts] = useState<ProductSummary[]>([]);
  const [activeProductSlug, setActiveProductSlug] = useState<string | null>(null);
  const [activeProject, setActiveProject] = useState<ProductProject | null>(null);
  const [workerState, setWorkerState] = useState<FlowWorkerState>(DEFAULT_WORKER_STATE);
  const [updateState, setUpdateState] = useState<UpdateState>(DEFAULT_UPDATE_STATE);

  // Fast relativePath -> absolutePath lookup per active product slug
  const [mediaPaths, setMediaPaths] = useState<Record<string, string>>({});
  const mediaCacheSlugRef = useRef<string | null>(null);
  const mediaCacheRef = useRef<Record<string, string>>({});

  // Cross-page navigation helper (Queue -> Review specific job)
  const [focusedReviewJobId, setFocusedReviewJobId] = useState<string | null>(null);

  // Delete product confirmation modal
  const [productToDelete, setProductToDelete] = useState<ProductSummary | null>(null);
  const [deletingProduct, setDeletingProduct] = useState(false);

  // Toasts
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const activeSlugRef = useRef<string | null>(null);
  activeSlugRef.current = activeProductSlug;

  const notify = useCallback((type: ToastType, title: string, description?: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-4), { id, type, title, description }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const resolveMediaForProject = useCallback(async (project: ProductProject | null) => {
    if (!project || !window.studioApi) {
      mediaCacheSlugRef.current = null;
      mediaCacheRef.current = {};
      setMediaPaths({});
      return;
    }

    if (mediaCacheSlugRef.current !== project.slug) {
      mediaCacheSlugRef.current = project.slug;
      mediaCacheRef.current = {};
    }

    const relPaths = collectProjectRelativePaths(project);
    const missing = relPaths.filter((rel) => !mediaCacheRef.current[rel]);

    if (missing.length > 0) {
      const resolvedEntries = await Promise.all(
        missing.map(async (rel) => {
          try {
            const abs = await window.studioApi.resolveProjectPath(project.slug, rel);
            return [rel, abs] as const;
          } catch {
            return [rel, ''] as const;
          }
        })
      );

      // Guard against stale async completion if user switched product
      if (mediaCacheSlugRef.current !== project.slug) return;

      for (const [rel, abs] of resolvedEntries) {
        if (abs) mediaCacheRef.current[rel] = abs;
      }
    }

    setMediaPaths({ ...mediaCacheRef.current });
  }, []);

  const refreshProductList = useCallback(async () => {
    if (!window.studioApi) return [];
    const list = await window.studioApi.listProducts();
    setProducts(list);
    return list;
  }, []);

  const refreshFormats = useCallback(async () => {
    if (!window.studioApi) return [];
    try {
      const list = await window.studioApi.listFormats();
      setFormats(list);
      return list;
    } catch (err) {
      notify(
        'error',
        'Erro ao carregar formatos',
        err instanceof Error ? err.message : String(err)
      );
      return [];
    }
  }, [notify]);

  const loadProductBySlug = useCallback(
    async (slug: string | null) => {
      setActiveProductSlug(slug);
      setFocusedReviewJobId(null);
      if (!slug || !window.studioApi) {
        setActiveProject(null);
        await resolveMediaForProject(null);
        return;
      }
      try {
        const proj = await window.studioApi.getProduct(slug);
        setActiveProject(proj);
        await resolveMediaForProject(proj);
      } catch (err) {
        notify(
          'error',
          'Erro ao carregar produto',
          err instanceof Error ? err.message : String(err)
        );
      }
    },
    [notify, resolveMediaForProject]
  );

  // Initial boot + IPC event subscriptions
  useEffect(() => {
    if (!hasApi) {
      setBooting(false);
      return;
    }

    let cancelled = false;

    async function bootstrap() {
      try {
        const [
          ver,
          loadedSettings,
          loadedModel,
          loadedFormats,
          loadedProducts,
          loadedWorker,
          loadedUpdate,
        ] = await Promise.all([
          window.studioApi.getAppVersion().catch(() => '0.3.0'),
          window.studioApi.getSettings(),
          window.studioApi.getBaseModel(),
          window.studioApi.listFormats().catch(() => [] as FormatSummary[]),
          window.studioApi.listProducts(),
          window.studioApi.getFlowWorkerState(),
          window.studioApi.getUpdateState(),
        ]);

        if (cancelled) return;

        setAppVersion(ver);
        setSettings(loadedSettings);
        setBaseModel(loadedModel);
        setFormats(loadedFormats);
        setProducts(loadedProducts);
        setWorkerState(loadedWorker);
        setUpdateState(loadedUpdate);

        if (loadedProducts.length > 0) {
          const initialSlug = loadedWorker.activeProjectSlug || loadedProducts[0].slug;
          const exists = loadedProducts.some((p) => p.slug === initialSlug);
          const chosenSlug = exists ? initialSlug : loadedProducts[0].slug;
          setActiveProductSlug(chosenSlug);
          const proj = await window.studioApi.getProduct(chosenSlug);
          if (!cancelled) {
            setActiveProject(proj);
            await resolveMediaForProject(proj);
            if (loadedFormats.length === 0) {
              setActiveView('queue');
            }
          }
        }
      } catch (err) {
        if (!cancelled) {
          notify(
            'error',
            'Erro ao inicializar aplicativo',
            err instanceof Error ? err.message : String(err)
          );
        }
      } finally {
        if (!cancelled) setBooting(false);
      }
    }

    void bootstrap();

    const unsubWorker = window.studioApi.onWorkerStateChange((nextState) => {
      setWorkerState(nextState);
    });

    const unsubProject = window.studioApi.onProjectUpdated((updatedProject) => {
      if (updatedProject.slug === activeSlugRef.current) {
        setActiveProject(updatedProject);
        void resolveMediaForProject(updatedProject);
      }
      void refreshProductList();
    });

    const unsubUpdate = window.studioApi.onUpdateStateChange((nextUpdate) => {
      setUpdateState(nextUpdate);
    });

    const unsubFormatExtract = window.studioApi.onFormatExtractProgress((progress) => {
      setExtractProgress(progress);
    });

    const unsubEditorRender = window.studioApi.onEditorRenderProgress((progress) => {
      setEditorProgress(progress);
    });

    return () => {
      cancelled = true;
      unsubWorker();
      unsubProject();
      unsubUpdate();
      unsubFormatExtract();
      unsubEditorRender();
    };
  }, [hasApi, notify, refreshProductList, resolveMediaForProject]);

  async function handleConnectFlowFromSidebar() {
    try {
      const res = await window.studioApi.connectFlowBrowser();
      if (res.data) setWorkerState(res.data);
      if (res.ok) {
        notify('success', 'Google Flow conectado');
      } else {
        notify('error', 'Falha ao conectar Google Flow', res.error);
      }
    } catch (err) {
      notify(
        'error',
        'Erro ao conectar navegador',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async function handleToggleBrowserFromSidebar() {
    try {
      const next = await window.studioApi.toggleFlowBrowserVisibility();
      setWorkerState(next);
    } catch (err) {
      notify(
        'error',
        'Erro ao alternar navegador',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async function handleProductCreated(created: ProductProject) {
    await refreshProductList();
    setActiveProductSlug(created.slug);
    setActiveProject(created);
    await resolveMediaForProject(created);
    setActiveView('queue');
  }

  function handleLocalProjectUpdated(updated: ProductProject) {
    setActiveProject(updated);
    void resolveMediaForProject(updated);
    void refreshProductList();
  }

  async function handleConfirmDeleteProduct() {
    if (!productToDelete) return;
    setDeletingProduct(true);
    try {
      const res = await window.studioApi.deleteProduct(productToDelete.slug);
      if (!res.ok) {
        notify('error', 'Não foi possível excluir produto', res.error);
        return;
      }

      notify('info', `Produto "${productToDelete.name}" excluído`);
      const wasActive = productToDelete.slug === activeProductSlug;
      setProductToDelete(null);

      const updatedList = await refreshProductList();
      if (wasActive) {
        const nextSlug = updatedList[0]?.slug ?? null;
        await loadProductBySlug(nextSlug);
      }
    } catch (err) {
      notify(
        'error',
        'Erro ao excluir produto',
        err instanceof Error ? err.message : String(err)
      );
    } finally {
      setDeletingProduct(false);
    }
  }

  async function handleSettingsUpdated(updated: AppSettings) {
    const rootChanged = settings?.rootFolder !== updated.rootFolder;
    setSettings(updated);
    if (rootChanged) {
      const [reloadedModel, reloadedProducts, reloadedFormats] = await Promise.all([
        window.studioApi.getBaseModel(),
        refreshProductList(),
        refreshFormats(),
      ]);
      setBaseModel(reloadedModel);
      setFormats(reloadedFormats);
      const nextSlug = reloadedProducts[0]?.slug ?? null;
      await loadProductBySlug(nextSlug);
    }
  }

  async function handleDownloadUpdate() {
    try {
      const next = await window.studioApi.downloadUpdate();
      setUpdateState(next);
    } catch (err) {
      notify(
        'error',
        'Erro ao baixar atualização',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  async function handleInstallUpdate() {
    try {
      await window.studioApi.installUpdate();
    } catch (err) {
      notify(
        'error',
        'Erro ao instalar atualização',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  // Graceful dev fallback when opened in a regular browser without Electron preload
  if (!hasApi) {
    return (
      <div className="h-screen w-screen bg-zinc-950 flex items-center justify-center p-6">
        <div className="max-w-md w-full studio-card rounded-2xl p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/35 flex items-center justify-center text-rose-400 mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-base font-bold text-zinc-100">ShopFlow</h1>
            <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
              A ponte nativa <span className="font-mono text-zinc-200">window.studioApi</span> não
              foi detectada. Execute o aplicativo pelo Electron (
              <span className="font-mono text-rose-300">npm run dev</span>) em vez de abrir
              diretamente no navegador.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (booting) {
    return (
      <div className="h-screen w-screen bg-zinc-950 flex flex-col items-center justify-center gap-3">
        <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-rose-500 to-rose-600 flex items-center justify-center shadow-lg shadow-rose-500/20">
          <Sparkles className="w-5 h-5 text-white" />
        </div>
        <div className="flex items-center gap-2 text-xs text-zinc-400">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-400" />
          Carregando ShopFlow...
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex bg-zinc-950 text-zinc-100 overflow-hidden">
      <Sidebar
        activeView={activeView}
        onNavigate={(view) => {
          if (view !== 'review') setFocusedReviewJobId(null);
          setActiveView(view);
        }}
        products={products}
        activeProductSlug={activeProductSlug}
        activeProject={activeProject}
        onSelectProduct={(slug) => void loadProductBySlug(slug)}
        onRequestDeleteProduct={(product) => setProductToDelete(product)}
        baseModel={baseModel}
        formatsCount={formats.length}
        workerState={workerState}
        onConnectFlow={() => void handleConnectFlowFromSidebar()}
        onToggleBrowserVisibility={() => void handleToggleBrowserFromSidebar()}
        appVersion={appVersion}
      />

      <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
        <UpdateBanner
          updateState={updateState}
          onDownload={() => void handleDownloadUpdate()}
          onInstall={() => void handleInstallUpdate()}
        />

        <main
          className={`flex-1 min-h-0 ${
            activeView === 'queue' ? 'overflow-hidden' : 'overflow-y-auto'
          }`}
        >
          {activeView === 'formats' && (
            <FormatsPage
              formats={formats}
              extractProgress={extractProgress}
              onFormatsChanged={async () => {
                await refreshFormats();
              }}
              onUseFormat={(slug) => {
                setPreselectedFormatSlug(slug);
                setActiveView('new-product');
              }}
              onNotify={notify}
            />
          )}

          {activeView === 'prompt-generator' && (
            <PromptGeneratorPage
              formats={formats}
              baseModel={baseModel}
              onNavigateToFormats={() => setActiveView('formats')}
              onNavigateToModels={() => setActiveView('models')}
              onNotify={notify}
            />
          )}

          {activeView === 'models' && (
            <ModelsPage
              baseModel={baseModel}
              onBaseModelUpdated={setBaseModel}
              onNotify={notify}
            />
          )}

          {activeView === 'new-product' && (
            <NewProductPage
              baseModel={baseModel}
              settings={settings}
              formats={formats}
              preselectedFormatSlug={preselectedFormatSlug}
              onClearPreselectedFormat={() => setPreselectedFormatSlug(null)}
              onProductCreated={(proj) => void handleProductCreated(proj)}
              onNavigateToModels={() => setActiveView('models')}
              onNotify={notify}
            />
          )}

          {activeView === 'queue' && (
            <QueuePage
              project={activeProject}
              mediaPaths={mediaPaths}
              workerState={workerState}
              onProjectUpdated={handleLocalProjectUpdated}
              onWorkerStateUpdated={setWorkerState}
              onNavigateToNewProduct={() => setActiveView('new-product')}
              onInspectJobInReview={(jobId) => {
                setFocusedReviewJobId(jobId);
                setActiveView('review');
              }}
              onNotify={notify}
            />
          )}

          {activeView === 'review' && (
            <ReviewPage
              project={activeProject}
              mediaPaths={mediaPaths}
              focusedJobId={focusedReviewJobId}
              onClearFocusedJob={() => setFocusedReviewJobId(null)}
              onProjectUpdated={handleLocalProjectUpdated}
              onNavigateToNewProduct={() => setActiveView('new-product')}
              onNavigateToVideoPrompts={() => setActiveView('video-prompts')}
              onNotify={notify}
            />
          )}

          {activeView === 'video-prompts' && (
            <VideoPromptsPage
              project={activeProject}
              mediaPaths={mediaPaths}
              onProjectUpdated={handleLocalProjectUpdated}
              onNavigateToReview={() => setActiveView('review')}
              onNavigateToNewProduct={() => setActiveView('new-product')}
              onOpenAutoEditor={() => setActiveView('auto-editor')}
              onNotify={notify}
            />
          )}

          {activeView === 'auto-editor' && (
            <AutoEditorPage
              activeProject={activeProject}
              editorProgress={editorProgress}
              onNotify={notify}
            />
          )}

          {activeView === 'settings' && (
            <SettingsPage
              settings={settings}
              updateState={updateState}
              onSettingsUpdated={(updated) => void handleSettingsUpdated(updated)}
              onUpdateStateChanged={setUpdateState}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Delete Product Confirmation Modal */}
      <Modal
        open={Boolean(productToDelete)}
        onClose={() => !deletingProduct && setProductToDelete(null)}
        title="Excluir produto?"
        subtitle={productToDelete?.name}
        size="sm"
        footer={
          <>
            <button
              type="button"
              disabled={deletingProduct}
              onClick={() => setProductToDelete(null)}
              className="px-3.5 py-2 rounded-xl text-xs font-medium text-zinc-300 hover:bg-zinc-800 transition-colors"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={deletingProduct}
              onClick={() => void handleConfirmDeleteProduct()}
              className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
            >
              {deletingProduct ? 'Excluindo...' : 'Excluir definitivamente'}
            </button>
          </>
        }
      >
        <p className="text-xs text-zinc-300 leading-relaxed">
          A pasta do produto, fotos copiadas, frames gerados e histórico de QA serão removidos do
          workspace. Esta ação não pode ser desfeita.
        </p>
      </Modal>

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default App;
