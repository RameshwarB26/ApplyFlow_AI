import Link from 'next/link';
import { Briefcase, PlusCircle } from 'lucide-react';
import { RecentJobSummary } from '@/types';
import { EmptyState } from '@/components/ui/EmptyState';
import { StatusBadge } from './StatusBadge';

interface RecentJobsTableProps {
  jobs: RecentJobSummary[];
}

function formatDate(isoDate: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(isoDate));
}

export function RecentApplicationsTable({ jobs }: RecentJobsTableProps) {
  if (jobs.length === 0) {
    return (
      <EmptyState
        icon={Briefcase}
        title="No jobs or applications recorded yet"
        description="Start by adding a job opportunity, importing a CSV/XLSX spreadsheet, or uploading a PDF resume."
        action={
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/add-job"
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700"
            >
              <PlusCircle className="h-4 w-4" />
              Add Job
            </Link>
            <Link
              href="/resumes"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Upload Resume
            </Link>
          </div>
        }
      />
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
            <tr>
              <th className="px-5 py-3.5">Company</th>
              <th className="px-5 py-3.5">Job Role</th>
              <th className="px-5 py-3.5">HR Email</th>
              <th className="px-5 py-3.5">Location</th>
              <th className="px-5 py-3.5">Source</th>
              <th className="px-5 py-3.5">Status</th>
              <th className="px-5 py-3.5">Added</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 bg-white">
            {jobs.map((item) => (
              <tr key={item.id} className="hover:bg-slate-50/80">
                <td className="whitespace-nowrap px-5 py-3.5 font-medium text-slate-900">
                  {item.companyName}
                </td>
                <td className="whitespace-nowrap px-5 py-3.5 text-slate-700">{item.jobRole}</td>
                <td className="whitespace-nowrap px-5 py-3.5 text-slate-600">{item.hrEmail}</td>
                <td className="whitespace-nowrap px-5 py-3.5 text-slate-500">
                  {item.location || '—'}
                </td>
                <td className="whitespace-nowrap px-5 py-3.5 capitalize text-slate-600">
                  {item.source}
                </td>
                <td className="whitespace-nowrap px-5 py-3.5">
                  {item.applicationStatus ? (
                    <StatusBadge status={item.applicationStatus} />
                  ) : (
                    <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-200">
                      Job Saved
                    </span>
                  )}
                </td>
                <td className="whitespace-nowrap px-5 py-3.5 text-slate-500">
                  {formatDate(item.createdAt)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
