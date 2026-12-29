import { Info } from 'lucide-react';

interface PhaseNoticeProps {
  title: string;
  description: string;
}

export function PhaseNotice({ title, description }: PhaseNoticeProps) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-3 text-sm text-indigo-950">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
      <div>
        <p className="font-medium">{title}</p>
        <p className="mt-0.5 text-indigo-800">{description}</p>
      </div>
    </div>
  );
}
