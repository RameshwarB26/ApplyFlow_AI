import { ApplicationStatus } from '@/types';

const STATUS_STYLES: Record<ApplicationStatus, { label: string; className: string }> = {
  pending_review: {
    label: 'Pending Review',
    className: 'bg-amber-50 text-amber-700 ring-amber-200',
  },
  approved: {
    label: 'Approved',
    className: 'bg-blue-50 text-blue-700 ring-blue-200',
  },
  sending: {
    label: 'Sending',
    className: 'bg-cyan-50 text-cyan-700 ring-cyan-200',
  },
  sent: {
    label: 'Sent',
    className: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  },
  rejected: {
    label: 'Skipped',
    className: 'bg-slate-100 text-slate-700 ring-slate-200',
  },
  failed: {
    label: 'Failed',
    className: 'bg-rose-50 text-rose-700 ring-rose-200',
  },
};

export function StatusBadge({ status }: { status: ApplicationStatus }) {
  const config = STATUS_STYLES[status];

  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${config.className}`}
    >
      {config.label}
    </span>
  );
}
