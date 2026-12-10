import type { CampaignStatus, EmailStatus } from '../types';

const STATUS_STYLES: Record<string, string> = {
  SENT: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  COMPLETED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  SCHEDULED: 'bg-sky-50 text-sky-700 border-sky-200',
  PENDING: 'bg-amber-50 text-amber-700 border-amber-200',
  DRAFT: 'bg-slate-100 text-slate-700 border-slate-200',
  PROCESSING: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  FAILED: 'bg-rose-50 text-rose-700 border-rose-200',
  PARTIAL_FAILURE: 'bg-orange-50 text-orange-700 border-orange-200',
  PAUSED: 'bg-slate-100 text-slate-600 border-slate-200',
};

export function StatusBadge({ status }: { status: EmailStatus | CampaignStatus | string }) {
  const style = STATUS_STYLES[status] ?? 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${style}`}
    >
      {status.replace('_', ' ')}
    </span>
  );
}

