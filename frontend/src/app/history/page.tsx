'use client';

import { useEffect, useState } from 'react';
import { Eye, History, Paperclip, RefreshCw, Search, X } from 'lucide-react';
import { StatusBadge } from '@/components/dashboard/StatusBadge';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { listApplications } from '@/lib/api';
import { ApplicationRecord, ApplicationStatus } from '@/types';

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

export default function ApplicationHistoryPage() {
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<ApplicationStatus | 'all'>('all');
  const [inspectApp, setInspectApp] = useState<ApplicationRecord | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = async (search = searchQuery, status = statusFilter) => {
    setLoading(true);
    setError(null);
    try {
      const data = await listApplications({
        search: search.trim() || undefined,
        status,
        limit: 100,
      });
      setApplications(data.applications);
      setCounts(data.counts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load application history.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadHistory(searchQuery, statusFilter);
    }, 200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, statusFilter]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Application History"
        description="Audit sent, approved, pending, skipped, and failed applications and verify duplicate-send protection."
        actions={
          <button
            type="button"
            onClick={() => void loadHistory()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      {error ? (
        <AlertBanner variant="error" message={error} onDismiss={() => setError(null)} />
      ) : null}

      {/* Summary Counts */}
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-7">
        {(
          [
            { key: 'all', label: 'All Records' },
            { key: 'sent', label: 'Sent' },
            { key: 'approved', label: 'Approved' },
            { key: 'sending', label: 'Sending' },
            { key: 'pending_review', label: 'Pending Review' },
            { key: 'rejected', label: 'Skipped' },
            { key: 'failed', label: 'Failed' },
          ] as const
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setStatusFilter(item.key)}
            className={`rounded-xl border p-3.5 text-left shadow-sm transition-colors ${
              statusFilter === item.key
                ? 'border-indigo-300 bg-indigo-50/70'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            }`}
          >
            <p className="text-xs font-medium text-slate-500">{item.label}</p>
            <p className="mt-1 text-xl font-semibold text-slate-900">
              {counts[item.key] ?? 0}
            </p>
          </button>
        ))}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by company, role, HR email, or subject..."
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as ApplicationStatus | 'all')}
          className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
        >
          <option value="all">All Statuses</option>
          <option value="sent">Sent</option>
          <option value="approved">Approved</option>
          <option value="sending">Sending</option>
          <option value="pending_review">Pending Review</option>
          <option value="rejected">Skipped</option>
          <option value="failed">Failed</option>
        </select>
      </div>

      {/* History Table */}
      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 shadow-sm">
          Loading application history...
        </div>
      ) : applications.length === 0 ? (
        <EmptyState
          icon={History}
          title="No application records found"
          description={
            searchQuery || statusFilter !== 'all'
              ? 'No applications match your current search or status filter.'
              : 'Generate an AI draft from a saved job and review it in the Email Review Queue to start tracking your history.'
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3.5">Company &amp; Role</th>
                  <th className="px-4 py-3.5">Recipient</th>
                  <th className="px-4 py-3.5">Attachment</th>
                  <th className="px-4 py-3.5">Match</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5">Sent / Updated</th>
                  <th className="px-4 py-3.5 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {applications.map((app) => (
                  <tr key={app.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3.5">
                      <p className="font-medium text-slate-900">{app.companyName}</p>
                      <p className="text-xs text-slate-600">{app.jobRole}</p>
                    </td>
                    <td className="px-4 py-3.5 text-slate-700">{app.hrEmail}</td>
                    <td className="px-4 py-3.5 text-xs text-slate-600">
                      {app.resumeFilename ? (
                        <span className="inline-flex items-center gap-1">
                          <Paperclip className="h-3.5 w-3.5 text-slate-400" />
                          {app.resumeFilename}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-xs font-medium text-indigo-700">
                      {app.matchScore !== null ? `${app.matchScore}%` : '—'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5">
                      <StatusBadge status={app.status} />
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-xs text-slate-500">
                      {app.sentAt ? formatDateTime(app.sentAt) : formatDateTime(app.updatedAt)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => setInspectApp(app)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Inspection Modal */}
      {inspectApp ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Inspect application record"
        >
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-semibold text-slate-900">
                    {inspectApp.jobRole} — {inspectApp.companyName}
                  </h3>
                  <StatusBadge status={inspectApp.status} />
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  To: {inspectApp.hrEmail}
                  {inspectApp.resumeFilename ? ` • Resume: ${inspectApp.resumeFilename}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectApp(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-sm">
              <div className="grid gap-3 rounded-lg bg-slate-50 p-4 text-xs sm:grid-cols-2">
                <div>
                  <p className="font-medium text-slate-500">Generated</p>
                  <p className="mt-0.5 text-slate-900">{formatDateTime(inspectApp.generatedAt)}</p>
                </div>
                <div>
                  <p className="font-medium text-slate-500">Approved</p>
                  <p className="mt-0.5 text-slate-900">{formatDateTime(inspectApp.approvedAt)}</p>
                </div>
                <div>
                  <p className="font-medium text-slate-500">Sent At</p>
                  <p className="mt-0.5 text-slate-900">{formatDateTime(inspectApp.sentAt)}</p>
                </div>
                <div>
                  <p className="font-medium text-slate-500">Gmail Message ID</p>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-800">
                    {inspectApp.gmailMessageId || '—'}
                  </p>
                </div>
              </div>

              {inspectApp.errorMessage ? (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                  <span className="font-semibold">Error:</span> {inspectApp.errorMessage}
                </div>
              ) : null}

              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Subject
                </p>
                <p className="mt-1 font-medium text-slate-900">
                  {inspectApp.emailSubject || '—'}
                </p>
              </div>

              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Email Body
                </p>
                <div className="mt-1.5 whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50/50 p-4 text-sm leading-relaxed text-slate-800">
                  {inspectApp.emailBody || '—'}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
