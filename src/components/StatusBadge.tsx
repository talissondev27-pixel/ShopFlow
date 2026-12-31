import type {
  FlowWorkerStatus,
  JobStatus,
  ModelAngle,
  QaStatus,
} from '@shared/types';
import { MODEL_ANGLE_LABELS } from '@shared/types';

type BadgeSize = 'xs' | 'sm';

const sizeClasses: Record<BadgeSize, string> = {
  xs: 'px-2 py-0.5 text-[11px] gap-1',
  sm: 'px-2.5 py-1 text-xs gap-1.5',
};

interface JobStatusBadgeProps {
  status: JobStatus;
  size?: BadgeSize;
}

const JOB_STATUS_CONFIG: Record<
  JobStatus,
  { label: string; className: string; dotClass: string; pulse?: boolean }
> = {
  pending: {
    label: 'Pendente',
    className: 'bg-zinc-800/90 text-zinc-300 border-zinc-700/80',
    dotClass: 'bg-zinc-400',
  },
  queued: {
    label: 'Na fila',
    className: 'bg-zinc-800/90 text-zinc-200 border-zinc-700',
    dotClass: 'bg-sky-400',
  },
  generating: {
    label: 'Gerando',
    className: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
    dotClass: 'bg-sky-400',
    pulse: true,
  },
  qa_running: {
    label: 'Rodando QA',
    className: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/35',
    dotClass: 'bg-indigo-400',
    pulse: true,
  },
  approved: {
    label: 'Aprovada',
    className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
    dotClass: 'bg-emerald-400',
  },
  retry_scheduled: {
    label: 'Retry agendado',
    className: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
    dotClass: 'bg-amber-400',
  },
  manual_review: {
    label: 'Revisão manual',
    className: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
    dotClass: 'bg-amber-400',
  },
  failed: {
    label: 'Falhou',
    className: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
    dotClass: 'bg-rose-400',
  },
  cancelled: {
    label: 'Cancelada',
    className: 'bg-zinc-900 text-zinc-500 border-zinc-800',
    dotClass: 'bg-zinc-600',
  },
};

export function JobStatusBadge({ status, size = 'xs' }: JobStatusBadgeProps) {
  const cfg = JOB_STATUS_CONFIG[status];
  return (
    <span
      className={`inline-flex items-center font-medium rounded-full border whitespace-nowrap ${sizeClasses[size]} ${cfg.className}`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full shrink-0 ${cfg.dotClass} ${
          cfg.pulse ? 'animate-pulse' : ''
        }`}
      />
      {cfg.label}
    </span>
  );
}

interface QaStatusBadgeProps {
  status: QaStatus;
  score?: number;
  size?: BadgeSize;
}

const QA_STATUS_CONFIG: Record<QaStatus, { label: string; className: string }> = {
  approved: {
    label: 'QA Aprovado',
    className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
  },
  retry: {
    label: 'QA Retry',
    className: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
  },
  manual_review: {
    label: 'QA Revisão',
    className: 'bg-orange-500/15 text-orange-300 border-orange-500/35',
  },
};

export function QaStatusBadge({ status, score, size = 'xs' }: QaStatusBadgeProps) {
  const cfg = QA_STATUS_CONFIG[status];
  return (
    <span
      className={`inline-flex items-center font-medium rounded-full border whitespace-nowrap ${sizeClasses[size]} ${cfg.className}`}
    >
      {cfg.label}
      {typeof score === 'number' && (
        <span className="font-semibold opacity-90">· {score}/100</span>
      )}
    </span>
  );
}

interface FlowWorkerBadgeProps {
  status: FlowWorkerStatus;
  browserOpen: boolean;
  size?: BadgeSize;
}

const WORKER_STATUS_CONFIG: Record<
  FlowWorkerStatus,
  { label: string; className: string; dotClass: string; pulse?: boolean }
> = {
  idle: {
    label: 'Pronto',
    className: 'bg-zinc-800/80 text-zinc-300 border-zinc-700/80',
    dotClass: 'bg-zinc-400',
  },
  running: {
    label: 'Gerando',
    className: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
    dotClass: 'bg-sky-400',
    pulse: true,
  },
  paused: {
    label: 'Pausado',
    className: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
    dotClass: 'bg-amber-400',
  },
  paused_auth: {
    label: 'Aguardando Login',
    className: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
    dotClass: 'bg-rose-400',
    pulse: true,
  },
  stopping: {
    label: 'Parando...',
    className: 'bg-zinc-800 text-zinc-300 border-zinc-700',
    dotClass: 'bg-zinc-400',
    pulse: true,
  },
  error: {
    label: 'Erro',
    className: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
    dotClass: 'bg-rose-500',
  },
};

export function FlowWorkerBadge({ status, browserOpen, size = 'xs' }: FlowWorkerBadgeProps) {
  const cfg = WORKER_STATUS_CONFIG[status];
  const label = status === 'idle' && browserOpen ? 'Conectado' : cfg.label;
  const dotClass = status === 'idle' && browserOpen ? 'bg-emerald-400' : cfg.dotClass;
  const className =
    status === 'idle' && browserOpen
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
      : cfg.className;

  return (
    <span
      className={`inline-flex items-center font-medium rounded-full border whitespace-nowrap ${sizeClasses[size]} ${className}`}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotClass} ${
          cfg.pulse ? 'animate-pulse' : ''
        }`}
      />
      {label}
    </span>
  );
}

interface ModelAngleBadgeProps {
  angle: ModelAngle;
  size?: BadgeSize;
}

const ANGLE_CLASS: Record<ModelAngle, string> = {
  frente: 'bg-rose-500/12 text-rose-300 border-rose-500/30',
  perfil: 'bg-sky-500/12 text-sky-300 border-sky-500/30',
  costas: 'bg-violet-500/12 text-violet-300 border-violet-500/30',
};

export function ModelAngleBadge({ angle, size = 'xs' }: ModelAngleBadgeProps) {
  return (
    <span
      className={`inline-flex items-center font-medium rounded-md border whitespace-nowrap ${sizeClasses[size]} ${ANGLE_CLASS[angle]}`}
    >
      {MODEL_ANGLE_LABELS[angle]}
    </span>
  );
}
