import { useState } from 'react';
import {
  CheckSquare,
  ChevronDown,
  Clapperboard,
  Eye,
  EyeOff,
  Film,
  Globe,
  ListChecks,
  PlusCircle,
  Settings,
  Sparkles,
  Trash2,
  UserSquare2,
  Wand2,
} from 'lucide-react';
import type {
  BaseModelMetadata,
  FlowWorkerState,
  ProductProject,
  ProductSummary,
} from '@shared/types';
import { MODEL_ANGLES } from '@shared/types';
import { FlowWorkerBadge } from './StatusBadge';
import { MediaImage } from './MediaImage';

export type NavView =
  | 'formats'
  | 'prompt-generator'
  | 'models'
  | 'new-product'
  | 'queue'
  | 'review'
  | 'video-prompts'
  | 'auto-editor'
  | 'settings';

interface SidebarProps {
  activeView: NavView;
  onNavigate: (view: NavView) => void;
  products: ProductSummary[];
  activeProductSlug: string | null;
  activeProject: ProductProject | null;
  onSelectProduct: (slug: string) => void;
  onRequestDeleteProduct: (product: ProductSummary) => void;
  baseModel: BaseModelMetadata | null;
  formatsCount?: number;
  workerState: FlowWorkerState;
  onConnectFlow: () => void;
  onToggleBrowserVisibility: () => void;
  appVersion: string;
}

export function Sidebar({
  activeView,
  onNavigate,
  products,
  activeProductSlug,
  activeProject,
  onSelectProduct,
  onRequestDeleteProduct,
  baseModel,
  formatsCount = 0,
  workerState,
  onConnectFlow,
  onToggleBrowserVisibility,
  appVersion,
}: SidebarProps) {
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const modelAnglesCount = baseModel
    ? MODEL_ANGLES.filter((angle) => Boolean(baseModel.angles?.[angle])).length
    : 0;

  const activeSummary = products.find((p) => p.slug === activeProductSlug) ?? null;

  const queuePendingCount = activeProject
    ? activeProject.jobs.filter((j) =>
        ['pending', 'queued', 'generating', 'qa_running', 'retry_scheduled'].includes(j.status)
      ).length
    : activeSummary?.pendingJobs ?? 0;

  const reviewAttentionCount = activeProject
    ? activeProject.jobs.filter((j) => j.status === 'manual_review' || j.status === 'failed').length
    : activeSummary?.manualReviewJobs ?? 0;

  const approvedCount = activeProject
    ? activeProject.jobs.filter((j) => j.status === 'approved').length
    : activeSummary?.approvedJobs ?? 0;

  const navItems: Array<{
    id: NavView;
    label: string;
    icon: typeof UserSquare2;
    badge?: string;
    badgeTone?: 'neutral' | 'emerald' | 'amber' | 'rose' | 'sky';
  }> = [
    {
      id: 'formats',
      label: 'Formatos',
      icon: Wand2,
      badge: formatsCount > 0 ? String(formatsCount) : undefined,
      badgeTone: 'neutral',
    },
    {
      id: 'prompt-generator',
      label: 'Gerador de Prompts',
      icon: Sparkles,
      badgeTone: 'rose',
    },
    {
      id: 'models',
      label: 'Modelo Base',
      icon: UserSquare2,
      badge: `${modelAnglesCount}/3`,
      badgeTone: modelAnglesCount === 3 ? 'emerald' : 'amber',
    },
    {
      id: 'new-product',
      label: 'Novo Produto',
      icon: PlusCircle,
    },
    {
      id: 'queue',
      label: 'Fila',
      icon: ListChecks,
      badge: queuePendingCount > 0 ? String(queuePendingCount) : undefined,
      badgeTone: workerState.status === 'running' ? 'sky' : 'neutral',
    },
    {
      id: 'review',
      label: 'Revisão',
      icon: CheckSquare,
      badge: reviewAttentionCount > 0 ? String(reviewAttentionCount) : undefined,
      badgeTone: 'amber',
    },
    {
      id: 'video-prompts',
      label: 'Prompts Vídeo',
      icon: Clapperboard,
      badge: approvedCount > 0 ? String(approvedCount) : undefined,
      badgeTone: 'emerald',
    },
    {
      id: 'auto-editor',
      label: 'Auto-Editor',
      icon: Film,
    },
    {
      id: 'settings',
      label: 'Configurações',
      icon: Settings,
    },
  ];

  const badgeToneClasses: Record<string, string> = {
    neutral: 'bg-zinc-800 text-zinc-300 border-zinc-700/80',
    emerald: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    amber: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    rose: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    sky: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  };

  return (
    <aside className="w-64 shrink-0 h-full bg-zinc-950 border-r border-zinc-800/80 flex flex-col select-none">
      {/* Branding */}
      <div className="px-4 py-4 border-b border-zinc-800/80 flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-rose-500 to-rose-600 shadow-lg shadow-rose-500/20 flex items-center justify-center shrink-0">
          <Sparkles className="w-4.5 h-4.5 text-white" />
        </div>
        <div className="min-w-0">
          <h1 className="text-sm font-bold text-zinc-100 tracking-tight truncate">
            ShopFlow
          </h1>
          <p className="text-[11px] text-zinc-500 truncate">Viral Video Pipeline</p>
        </div>
      </div>

      {/* Active Product Selector */}
      <div className="px-3 pt-3 pb-2 border-b border-zinc-800/60">
        <div className="flex items-center justify-between mb-1.5 px-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Produto Ativo
          </span>
          <span className="text-[10px] text-zinc-500">{products.length} projeto(s)</span>
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => setDropdownOpen((v) => !v)}
            className="w-full flex items-center gap-2.5 p-2 rounded-xl bg-zinc-900/90 hover:bg-zinc-900 border border-zinc-800 hover:border-zinc-700 transition-colors text-left"
          >
            <div className="w-8 h-8 rounded-lg overflow-hidden bg-zinc-950 border border-zinc-800 shrink-0">
              {activeSummary?.thumbnailPath ? (
                <MediaImage
                  absolutePath={activeSummary.thumbnailPath}
                  alt={activeSummary.name}
                  fallbackLabel=""
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[10px] font-semibold text-zinc-600">
                  {activeSummary ? activeSummary.name.slice(0, 2).toUpperCase() : '—'}
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-zinc-100 truncate">
                {activeSummary ? activeSummary.name : 'Nenhum produto'}
              </p>
              <p className="text-[10px] text-zinc-400 truncate">
                {activeSummary
                  ? `${activeSummary.approvedJobs}/${activeSummary.totalJobs} aprov. · ${activeSummary.colorsCount} cor(es)`
                  : 'Crie um produto para começar'}
              </p>
            </div>
            <ChevronDown
              className={`w-4 h-4 text-zinc-500 shrink-0 transition-transform ${
                dropdownOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {dropdownOpen && (
            <div className="absolute left-0 right-0 mt-1.5 z-30 rounded-xl bg-zinc-900 border border-zinc-800 shadow-2xl shadow-black/80 overflow-hidden">
              <div className="max-h-60 overflow-y-auto py-1">
                {products.length === 0 ? (
                  <p className="px-3 py-3 text-xs text-zinc-500 text-center">
                    Nenhum produto cadastrado ainda.
                  </p>
                ) : (
                  products.map((product) => {
                    const isSelected = product.slug === activeProductSlug;
                    return (
                      <div
                        key={product.slug}
                        className={`flex items-center gap-2 px-2.5 py-2 transition-colors ${
                          isSelected ? 'bg-rose-500/12' : 'hover:bg-zinc-800/80'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectProduct(product.slug);
                            setDropdownOpen(false);
                          }}
                          className="flex items-center gap-2 min-w-0 flex-1 text-left"
                        >
                          <div className="w-7 h-7 rounded-md overflow-hidden bg-zinc-950 border border-zinc-800 shrink-0">
                            {product.thumbnailPath ? (
                              <MediaImage
                                absolutePath={product.thumbnailPath}
                                alt={product.name}
                                fallbackLabel=""
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-[10px] text-zinc-600">
                                {product.name.slice(0, 2).toUpperCase()}
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-xs font-medium truncate ${
                                isSelected ? 'text-rose-200' : 'text-zinc-200'
                              }`}
                            >
                              {product.name}
                            </p>
                            <p className="text-[10px] text-zinc-500 truncate">
                              {product.approvedJobs}/{product.totalJobs} aprov. ·{' '}
                              {product.manualReviewJobs > 0
                                ? `${product.manualReviewJobs} rev.`
                                : `${product.pendingJobs} pend.`}
                            </p>
                          </div>
                        </button>
                        <button
                          type="button"
                          title="Excluir produto"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDropdownOpen(false);
                            onRequestDeleteProduct(product);
                          }}
                          className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
              <div className="border-t border-zinc-800 p-1.5 bg-zinc-950/60">
                <button
                  type="button"
                  onClick={() => {
                    setDropdownOpen(false);
                    onNavigate('new-product');
                  }}
                  className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-rose-300 hover:bg-rose-500/15 transition-colors"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  Novo Produto
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Main Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium transition-all ${
                active
                  ? 'bg-rose-500/15 text-rose-100 border border-rose-500/30 shadow-sm shadow-rose-500/10'
                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900/90 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-rose-400' : 'text-zinc-500'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge && (
                <span
                  className={`px-1.5 py-0.5 text-[10px] font-semibold rounded-md border shrink-0 ${
                    badgeToneClasses[item.badgeTone ?? 'neutral']
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Flow Browser Compact Status Card */}
      <div className="p-3 border-t border-zinc-800/80 space-y-2.5 bg-zinc-950/90">
        <div className="rounded-xl bg-zinc-900/80 border border-zinc-800/90 p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-zinc-300">
              <Globe className="w-3.5 h-3.5 text-zinc-400" />
              Google Flow
            </span>
            <FlowWorkerBadge
              status={workerState.status}
              browserOpen={workerState.browserOpen}
              size="xs"
            />
          </div>

          {workerState.browserOpen ? (
            <button
              type="button"
              onClick={onToggleBrowserVisibility}
              className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-medium transition-colors"
            >
              {workerState.browserVisible ? (
                <>
                  <EyeOff className="w-3.5 h-3.5 text-zinc-400" />
                  Ocultar navegador
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5 text-sky-400" />
                  Mostrar navegador
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={onConnectFlow}
              className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px] font-medium transition-colors"
            >
              <Globe className="w-3.5 h-3.5 text-rose-400" />
              Conectar navegador
            </button>
          )}
        </div>

        <div className="flex items-center justify-between px-1 text-[10px] text-zinc-500">
          <span>ShopFlow Desktop</span>
          <span className="font-mono">v{appVersion || '0.1.0'}</span>
        </div>
      </div>
    </aside>
  );
}
