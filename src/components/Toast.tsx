import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  type: ToastType;
  title: string;
  description?: string;
}

interface ToastStackProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

const TOAST_STYLES: Record<ToastType, { border: string; icon: typeof Info; iconColor: string }> = {
  success: {
    border: 'border-emerald-500/35 bg-zinc-900/95',
    icon: CheckCircle2,
    iconColor: 'text-emerald-400',
  },
  error: {
    border: 'border-rose-500/40 bg-zinc-900/95',
    icon: AlertCircle,
    iconColor: 'text-rose-400',
  },
  warning: {
    border: 'border-amber-500/40 bg-zinc-900/95',
    icon: AlertTriangle,
    iconColor: 'text-amber-400',
  },
  info: {
    border: 'border-sky-500/35 bg-zinc-900/95',
    icon: Info,
    iconColor: 'text-sky-400',
  },
};

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none"
    >
      {toasts.map((toast) => {
        const style = TOAST_STYLES[toast.type];
        const Icon = style.icon;
        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto animate-studio-in flex items-start gap-2.5 px-3.5 py-3 rounded-xl border shadow-2xl shadow-black/60 backdrop-blur-md ${style.border}`}
          >
            <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${style.iconColor}`} />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-zinc-100 leading-snug">{toast.title}</p>
              {toast.description && (
                <p className="text-[11px] text-zinc-400 mt-0.5 leading-relaxed break-words">
                  {toast.description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="p-1 -m-1 text-zinc-500 hover:text-zinc-200 rounded-lg transition-colors"
              aria-label="Fechar notificação"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
