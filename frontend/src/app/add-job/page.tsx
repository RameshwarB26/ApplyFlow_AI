'use client';

import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Briefcase,
  Edit3,
  ExternalLink,
  Eye,
  MapPin,
  PlusCircle,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { StatusBadge } from '@/components/dashboard/StatusBadge';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import {
  createJob,
  deleteJob,
  generateApplicationDraft,
  listJobs,
  updateJob,
} from '@/lib/api';
import { JobInput, JobRecord } from '@/types';

const EMPTY_JOB_FORM: JobInput = {
  companyName: '',
  hrName: '',
  hrEmail: '',
  jobRole: '',
  jobDescription: '',
  jobUrl: '',
  location: '',
  notes: '',
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(iso));
}

export default function AddJobPage() {
  const [form, setForm] = useState<JobInput>(EMPTY_JOB_FORM);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [totalJobs, setTotalJobs] = useState(0);
  const [loadingJobs, setLoadingJobs] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'manual' | 'bulk'>('all');

  const [alert, setAlert] = useState<{ variant: 'success' | 'error'; message: string } | null>(
    null
  );
  const [inspectJob, setInspectJob] = useState<JobRecord | null>(null);
  const [generatingJobId, setGeneratingJobId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<JobRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchJobs = async (searchValue = searchQuery, sourceValue = sourceFilter) => {
    setLoadingJobs(true);
    try {
      const data = await listJobs({
        search: searchValue.trim() || undefined,
        source: sourceValue,
        limit: 50,
      });
      setJobs(data.jobs);
      setTotalJobs(data.total);
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to load jobs.',
      });
    } finally {
      setLoadingJobs(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchJobs(searchQuery, sourceFilter);
    }, 200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, sourceFilter]);

  const resetForm = () => {
    setForm(EMPTY_JOB_FORM);
    setEditingId(null);
  };

  const handleEdit = (job: JobRecord) => {
    setEditingId(job.id);
    setForm({
      companyName: job.companyName,
      hrName: job.hrName ?? '',
      hrEmail: job.hrEmail,
      jobRole: job.jobRole,
      jobDescription: job.jobDescription,
      jobUrl: job.jobUrl ?? '',
      location: job.location ?? '',
      notes: job.notes ?? '',
    });
    setAlert(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const validateClientForm = (): string | null => {
    if (!form.companyName.trim()) return 'Company name is required.';
    if (!form.jobRole.trim()) return 'Job role is required.';
    if (!form.hrEmail.trim()) return 'HR email is required.';
    if (!EMAIL_REGEX.test(form.hrEmail.trim())) return 'Please enter a valid HR email address.';
    if (!form.jobDescription.trim()) return 'Job description is required.';

    const url = (form.jobUrl ?? '').trim();
    if (url) {
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return 'Job posting URL must start with http:// or https://.';
        }
      } catch {
        return 'Job posting URL is not a valid URL.';
      }
    }

    return null;
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setAlert(null);

    const validationError = validateClientForm();
    if (validationError) {
      setAlert({ variant: 'error', message: validationError });
      return;
    }

    const payload: JobInput = {
      companyName: form.companyName.trim(),
      hrName: (form.hrName ?? '').trim() || null,
      hrEmail: form.hrEmail.trim(),
      jobRole: form.jobRole.trim(),
      jobDescription: form.jobDescription.trim(),
      jobUrl: (form.jobUrl ?? '').trim() || null,
      location: (form.location ?? '').trim() || null,
      notes: (form.notes ?? '').trim() || null,
    };

    setSubmitting(true);
    try {
      if (editingId !== null) {
        const updated = await updateJob(editingId, payload);
        setAlert({
          variant: 'success',
          message: `Updated "${updated.jobRole}" at ${updated.companyName}.`,
        });
      } else {
        const created = await createJob(payload);
        setAlert({
          variant: 'success',
          message: `Saved "${created.jobRole}" at ${created.companyName}.`,
        });
      }
      resetForm();
      await fetchJobs(searchQuery, sourceFilter);
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to save job.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleGenerateDraft = async (job: JobRecord) => {
    setGeneratingJobId(job.id);
    setAlert(null);
    try {
      const result = await generateApplicationDraft({ jobId: job.id });
      await fetchJobs(searchQuery, sourceFilter);
      setAlert({
        variant: 'success',
        message: `Generated AI draft for "${job.jobRole}" at ${job.companyName} (${result.application.matchScore ?? 0}% match). Open Email Review Queue to review and approve before sending.`,
      });
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to generate AI draft.',
      });
    } finally {
      setGeneratingJobId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setAlert(null);
    try {
      await deleteJob(deleteTarget.id);
      if (editingId === deleteTarget.id) {
        resetForm();
      }
      if (inspectJob?.id === deleteTarget.id) {
        setInspectJob(null);
      }
      const label = `${deleteTarget.jobRole} at ${deleteTarget.companyName}`;
      setDeleteTarget(null);
      await fetchJobs(searchQuery, sourceFilter);
      setAlert({
        variant: 'success',
        message: `Deleted "${label}".`,
      });
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to delete job.',
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Add Job"
        description="Enter a job opportunity manually with HR contact details, or edit and manage saved job postings."
      />

      {alert ? (
        <AlertBanner
          variant={alert.variant}
          message={alert.message}
          onDismiss={() => setAlert(null)}
        />
      ) : null}

      {/* Manual Job Entry / Edit Form */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        noValidate
        className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <h2 className="text-base font-semibold text-slate-900">
            {editingId !== null ? `Edit Job #${editingId}` : 'New Job Opportunity'}
          </h2>
          {editingId !== null ? (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
              Cancel Edit
            </button>
          ) : null}
        </div>

        <div className="mt-5 grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="companyName" className="block text-sm font-medium text-slate-700">
              Company Name <span className="text-rose-500">*</span>
            </label>
            <input
              id="companyName"
              type="text"
              required
              value={form.companyName}
              onChange={(e) => setForm((prev) => ({ ...prev, companyName: e.target.value }))}
              placeholder="e.g., Acme Technologies"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div>
            <label htmlFor="jobRole" className="block text-sm font-medium text-slate-700">
              Job Role <span className="text-rose-500">*</span>
            </label>
            <input
              id="jobRole"
              type="text"
              required
              value={form.jobRole}
              onChange={(e) => setForm((prev) => ({ ...prev, jobRole: e.target.value }))}
              placeholder="e.g., Full-Stack Software Engineer"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div>
            <label htmlFor="hrName" className="block text-sm font-medium text-slate-700">
              HR / Recruiter Name
            </label>
            <input
              id="hrName"
              type="text"
              value={form.hrName ?? ''}
              onChange={(e) => setForm((prev) => ({ ...prev, hrName: e.target.value }))}
              placeholder="e.g., Priya Nair (optional)"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div>
            <label htmlFor="hrEmail" className="block text-sm font-medium text-slate-700">
              HR / Recruiter Email <span className="text-rose-500">*</span>
            </label>
            <input
              id="hrEmail"
              type="email"
              required
              value={form.hrEmail}
              onChange={(e) => setForm((prev) => ({ ...prev, hrEmail: e.target.value }))}
              placeholder="hiring@company.com"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div>
            <label htmlFor="jobUrl" className="block text-sm font-medium text-slate-700">
              Job Posting URL
            </label>
            <input
              id="jobUrl"
              type="url"
              value={form.jobUrl ?? ''}
              onChange={(e) => setForm((prev) => ({ ...prev, jobUrl: e.target.value }))}
              placeholder="https://careers.company.com/jobs/123"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div>
            <label htmlFor="location" className="block text-sm font-medium text-slate-700">
              Location
            </label>
            <input
              id="location"
              type="text"
              value={form.location ?? ''}
              onChange={(e) => setForm((prev) => ({ ...prev, location: e.target.value }))}
              placeholder="e.g., Remote, Bengaluru"
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="jobDescription" className="block text-sm font-medium text-slate-700">
              Job Description <span className="text-rose-500">*</span>
            </label>
            <textarea
              id="jobDescription"
              rows={6}
              required
              value={form.jobDescription}
              onChange={(e) => setForm((prev) => ({ ...prev, jobDescription: e.target.value }))}
              placeholder="Paste the full job description, required skills, and responsibilities..."
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="notes" className="block text-sm font-medium text-slate-700">
              Additional Notes
            </label>
            <textarea
              id="notes"
              rows={2}
              value={form.notes ?? ''}
              onChange={(e) => setForm((prev) => ({ ...prev, notes: e.target.value }))}
              placeholder="Referral info, salary range, or personal reminders (optional)..."
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>
        </div>

        <div className="mt-6 flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
          {editingId !== null ? (
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
          ) : null}
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
          >
            <PlusCircle className="h-4 w-4" />
            {submitting ? 'Saving...' : editingId !== null ? 'Update Job' : 'Save Job'}
          </button>
        </div>
      </form>

      {/* Saved Jobs List */}
      <section className="space-y-4">
        <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Saved Jobs ({totalJobs})</h2>
            <p className="text-xs text-slate-500">
              Search, filter, inspect, edit, or delete job opportunities in MySQL.
            </p>
          </div>
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search company, role, email..."
                className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
            <select
              aria-label="Filter by source"
              value={sourceFilter}
              onChange={(e) =>
                setSourceFilter(e.target.value as 'all' | 'manual' | 'bulk')
              }
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            >
              <option value="all">All Sources</option>
              <option value="manual">Manual Entry</option>
              <option value="bulk">Bulk Import</option>
            </select>
          </div>
        </div>

        {loadingJobs ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 shadow-sm">
            Loading saved jobs...
          </div>
        ) : jobs.length === 0 ? (
          <EmptyState
            icon={Briefcase}
            title="No jobs found"
            description={
              searchQuery || sourceFilter !== 'all'
                ? 'No saved jobs match your current search or filter.'
                : 'Add your first job opportunity using the form above or import a spreadsheet.'
            }
          />
        ) : (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3.5">Company &amp; Role</th>
                    <th className="px-4 py-3.5">HR Contact</th>
                    <th className="px-4 py-3.5">Location</th>
                    <th className="px-4 py-3.5">Source</th>
                    <th className="px-4 py-3.5">Status</th>
                    <th className="px-4 py-3.5">Added</th>
                    <th className="px-4 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {jobs.map((job) => (
                    <tr key={job.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-slate-900">{job.companyName}</p>
                        <p className="text-xs text-slate-600">{job.jobRole}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="text-slate-800">{job.hrEmail}</p>
                        {job.hrName ? (
                          <p className="text-xs text-slate-500">{job.hrName}</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3.5 text-slate-600">{job.location || '—'}</td>
                      <td className="px-4 py-3.5">
                        <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium capitalize text-slate-700">
                          {job.source}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        {job.applicationStatus ? (
                          <StatusBadge status={job.applicationStatus} />
                        ) : (
                          <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                            Not Drafted
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-slate-500">
                        {formatDate(job.createdAt)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {job.applicationStatus === null || job.applicationStatus === 'rejected' ? (
                            <button
                              type="button"
                              onClick={() => void handleGenerateDraft(job)}
                              disabled={generatingJobId === job.id}
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
                            >
                              <Sparkles className="h-3.5 w-3.5" />
                              {generatingJobId === job.id ? 'Generating...' : 'Generate Draft'}
                            </button>
                          ) : job.applicationStatus !== 'sent' ? (
                            <Link
                              href="/review-queue"
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                            >
                              Review Draft
                            </Link>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => setInspectJob(job)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            View
                          </button>
                          <button
                            type="button"
                            onClick={() => handleEdit(job)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(job)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Job Details Modal */}
      {inspectJob ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Job details"
        >
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">{inspectJob.jobRole}</h3>
                <p className="text-sm text-slate-600">{inspectJob.companyName}</p>
              </div>
              <button
                type="button"
                onClick={() => setInspectJob(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="Close job details"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-sm">
              <div className="grid gap-3 rounded-lg bg-slate-50 p-4 sm:grid-cols-2">
                <div>
                  <p className="text-xs font-medium text-slate-500">HR Contact</p>
                  <p className="mt-0.5 text-slate-900">
                    {inspectJob.hrName ? `${inspectJob.hrName} (${inspectJob.hrEmail})` : inspectJob.hrEmail}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-500">Location</p>
                  <p className="mt-0.5 flex items-center gap-1 text-slate-900">
                    <MapPin className="h-3.5 w-3.5 text-slate-400" />
                    {inspectJob.location || 'Not specified'}
                  </p>
                </div>
                {inspectJob.jobUrl ? (
                  <div className="sm:col-span-2">
                    <p className="text-xs font-medium text-slate-500">Job Posting URL</p>
                    <a
                      href={inspectJob.jobUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-0.5 inline-flex items-center gap-1 break-all text-indigo-600 hover:underline"
                    >
                      {inspectJob.jobUrl}
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                    </a>
                  </div>
                ) : null}
              </div>

              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Job Description
                </p>
                <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-slate-800">
                  {inspectJob.jobDescription}
                </p>
              </div>

              {inspectJob.notes ? (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Notes
                  </p>
                  <p className="mt-1.5 whitespace-pre-wrap text-slate-700">{inspectJob.notes}</p>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete Job"
        description={
          deleteTarget
            ? `Are you sure you want to delete "${deleteTarget.jobRole}" at ${deleteTarget.companyName}?`
            : ''
        }
        loading={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
