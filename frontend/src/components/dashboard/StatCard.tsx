import { LucideIcon } from 'lucide-react';

interface StatCardProps {
  label: string;
  value: number;
  helperText: string;
  icon: LucideIcon;
  accentClassName: string;
}

export function StatCard({
  label,
  value,
  helperText,
  icon: Icon,
  accentClassName,
}: StatCardProps) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-slate-600">{label}</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">{value}</p>
        </div>
        <div className={`flex h-10 w-10 items-center justify-center rounded-lg ${accentClassName}`}>
          <Icon className="h-5 w-5" />
        </div>
      </div>
      <p className="mt-3 text-xs text-slate-500">{helperText}</p>
    </div>
  );
}
