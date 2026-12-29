'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  Mail,
  MailCheck,
  Paperclip,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { StatusBadge } from '@/components/dashboard/StatusBadge';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import {
  approveApplicationDraft,
  approveApplicationDrafts,
  deleteApplicationDraft,
  enqueueDraftBatch,
  generateApplicationDraft,
  getDraftQueue,
  getOAuthStatus,
  listApplications,
  listJobs,
  listPreferences,
  listResumes,
  rejectApplicationDraft,
  sendApprovedApplication,
  sendApprovedApplications,
  updateApplicationDraft,
} from '@/lib/api';
import {
  ApplicationRecord,
  GmailConnectionStatus,
  JobPreferenceRecord,
  JobRecord,
  ResumeRecord,
} from '@/types';

type QueueTab = 'pending_review' | 'approved' | 'sending' | 'failed' | 'queue_all';

interface DraftEditState {
  emailSubject: string;
  emailBody: string;
  resumeId: number | null;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export default function EmailReviewQueuePage() {
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [resumes, setResumes] = useState<ResumeRecord[]>([]);
  const [preferences, setPreferences] = useState<JobPreferenceRecord[]>([]);
  const [gmailStatus, setGmailStatus] = useState<GmailConnectionStatus | null>(null);

  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<QueueTab>('pending_review');
  const [searchQuery, setSearchQuery] = useState('');

  // Draft generation bar state
  const [selectedJobId, setSelectedJobId] = useState<string>('');
  const [selectedResumeId, setSelectedResumeId] = useState<string>('');
  const [selectedPrefId, setSelectedPrefId] = useState<string>('');
  const [generating, setGenerating] = useState(false);
  const [queueing, setQueueing] = useState(false);
  const [queueActive, setQueueActive] = useState(false);
  const [queueSummary, setQueueSummary] = useState<string | null>(null);

  // Per-card edits & busy states
  const [edits, setEdits] = useState<Record<number, DraftEditState>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [expandedAnalysis, setExpandedAnalysis] = useState<Record<number, boolean>>({});
  const [selectedApplicationIds, setSelectedApplicationIds] = useState<number[]>([]);
  const [batchApproving, setBatchApproving] = useState(false);
  const [batchSending, setBatchSending] = useState(false);
  const [batchSendTargets, setBatchSendTargets] = useState<ApplicationRecord[]>([]);
  const [sequentialReview, setSequentialReview] = useState(false);
  const [reviewSequence, setReviewSequence] = useState<number[]>([]);
  const [reviewIndex, setReviewIndex] = useState(0);

  // Confirmations
  const [sendTarget, setSendTarget] = useState<ApplicationRecord | null>(null);
  const [sending, setSending] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ApplicationRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [alert, setAlert] = useState<{ variant: 'success' | 'error' | 'info'; message: string } | null>(
    null
  );

  const loadAll = async () => {
    setLoading(true);
    try {
      const [appsData, jobsData, resumesData, prefsData, authData] = await Promise.all([
        listApplications({ limit: 100 }),
        listJobs({ limit: 100 }),
        listResumes(),
        listPreferences(),
        getOAuthStatus(),
      ]);

      setApplications(appsData.applications);
      setCounts(appsData.counts);
      setJobs(jobsData.jobs);
      setResumes(resumesData);
      setPreferences(prefsData);
      setGmailStatus(authData.gmail);

      const defaultResume = resumesData.find((r) => r.isDefault) || resumesData[0];
      if (defaultResume && !selectedResumeId) {
        setSelectedResumeId(String(defaultResume.id));
      }
      if (prefsData.length > 0 && !selectedPrefId) {
        setSelectedPrefId(String(prefsData[0].id));
      }

      const initialEdits: Record<number, DraftEditState> = {};
      for (const app of appsData.applications) {
        initialEdits[app.id] = {
          emailSubject: app.emailSubject ?? '',
          emailBody: app.emailBody ?? '',
          resumeId: app.resumeId,
        };
      }
      setEdits(initialEdits);
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to load review queue.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!queueActive) return undefined;
    const timer = setInterval(() => {
      void getDraftQueue()
        .then(async (snapshot) => {
          const waiting =
            snapshot.counts.queued + snapshot.counts.processing + snapshot.counts.deferred;
          setQueueSummary(
            waiting > 0
              ? `Draft queue: ${snapshot.counts.processing} running, ${snapshot.counts.queued} waiting, ${snapshot.counts.deferred} paused for rate limit, ${snapshot.counts.failed} failed.`
              : `Draft queue finished. ${snapshot.counts.completed} completed, ${snapshot.counts.failed} failed.`
          );
          if (waiting === 0) {
            setQueueActive(false);
            await loadAll();
          }
        })
        .catch(() => undefined);
    }, 3000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queueActive]);

  const draftableJobs = useMemo(() => {
    return jobs.filter(
      (job) => job.applicationStatus === null || job.applicationStatus === 'rejected'
    );
  }, [jobs]);

  const queueItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return applications.filter((app) => {
      if (activeTab === 'queue_all') {
        if (
          app.status !== 'pending_review' &&
          app.status !== 'approved' &&
          app.status !== 'sending' &&
          app.status !== 'failed'
        ) {
          return false;
        }
      } else if (app.status !== activeTab) {
        return false;
      }

      if (!q) return true;
      return (
        app.companyName.toLowerCase().includes(q) ||
        app.jobRole.toLowerCase().includes(q) ||
        app.hrEmail.toLowerCase().includes(q) ||
        (app.emailSubject ?? '').toLowerCase().includes(q)
      );
    });
  }, [applications, activeTab, searchQuery]);

  const pendingReviewItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return applications.filter(
      (app) =>
        app.status === 'pending_review' &&
        (!q ||
          app.companyName.toLowerCase().includes(q) ||
          app.jobRole.toLowerCase().includes(q) ||
          app.hrEmail.toLowerCase().includes(q) ||
          (app.emailSubject ?? '').toLowerCase().includes(q))
    );
  }, [applications, searchQuery]);

  const isDirty = (app: ApplicationRecord): boolean => {
    const edit = edits[app.id];
    if (!edit) return false;
    return (
      edit.emailSubject.trim() !== (app.emailSubject ?? '').trim() ||
      edit.emailBody.trim() !== (app.emailBody ?? '').trim() ||
      edit.resumeId !== app.resumeId
    );
  };

  const canBulkApprove = (app: ApplicationRecord): boolean =>
    app.status === 'pending_review' &&
    !isDirty(app) &&
    Boolean(
      app.generatedAt &&
        app.aiModel &&
        app.emailSubject?.trim() &&
        app.emailBody?.trim() &&
        EMAIL_REGEX.test(app.hrEmail) &&
        app.resumeId &&
        resumes.some((resume) => resume.id === app.resumeId)
    );

  const canBulkSend = (app: ApplicationRecord): boolean =>
    app.status === 'approved' &&
    !isDirty(app) &&
    Boolean(
      app.generatedAt &&
        app.aiModel &&
        app.emailSubject?.trim() &&
        app.emailBody?.trim() &&
        EMAIL_REGEX.test(app.hrEmail) &&
        app.resumeId &&
        resumes.some((resume) => resume.id === app.resumeId)
    );

  const selectableItems = queueItems.filter(
    (app) => canBulkApprove(app) || canBulkSend(app)
  );
  const selectedPendingIds = selectedApplicationIds.filter((id) => {
    const app = applications.find((item) => item.id === id);
    return app ? canBulkApprove(app) : false;
  });
  const selectedApprovedItems = selectedApplicationIds
    .map((id) => applications.find((app) => app.id === id))
    .filter((app): app is ApplicationRecord => Boolean(app && canBulkSend(app)));
  const currentReviewId = reviewSequence[reviewIndex];
  const visibleQueueItems = sequentialReview
    ? queueItems.filter((app) => app.id === currentReviewId)
    : queueItems;

  const toggleApplicationSelection = (id: number) => {
    setSelectedApplicationIds((current) =>
      current.includes(id) ? current.filter((selectedId) => selectedId !== id) : [...current, id]
    );
  };

  const toggleSelectAllEligible = () => {
    const ids = selectableItems.map((app) => app.id);
    const allSelected = ids.length > 0 && ids.every((id) => selectedApplicationIds.includes(id));
    setSelectedApplicationIds((current) =>
      allSelected
        ? current.filter((id) => !ids.includes(id))
        : [...new Set([...current, ...ids])]
    );
  };

  const moveToNextReview = () => {
    if (reviewIndex + 1 >= reviewSequence.length) {
      setSequentialReview(false);
      setReviewSequence([]);
      setReviewIndex(0);
      setAlert({ variant: 'success', message: 'Sequential review is complete.' });
      return;
    }
    setReviewIndex((index) => index + 1);
  };

  const startSequentialReview = () => {
    const ids = pendingReviewItems.map((app) => app.id);
    if (ids.length === 0) {
      setAlert({ variant: 'info', message: 'There are no pending drafts to review.' });
      return;
    }
    setReviewSequence(ids);
    setReviewIndex(0);
    setSequentialReview(true);
    setActiveTab('pending_review');
  };

  const handleGenerate = async () => {
    if (!selectedJobId) {
      setAlert({ variant: 'error', message: 'Please select a saved job to generate a draft.' });
      return;
    }

    setGenerating(true);
    setAlert(null);
    try {
      const result = await generateApplicationDraft({
        jobId: Number(selectedJobId),
        resumeId: selectedResumeId ? Number(selectedResumeId) : null,
        preferenceId: selectedPrefId ? Number(selectedPrefId) : null,
      });

      setSelectedJobId('');
      setActiveTab('pending_review');
      await loadAll();
      setAlert({
        variant: 'success',
        message: `Generated personalized draft for "${result.application.jobRole}" at ${result.application.companyName} (${result.profileCached ? 'used cached resume profile' : 'analyzed & cached resume profile'}). Review and approve before sending.`,
      });
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to generate AI draft.',
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleQueueAll = async () => {
    setQueueing(true);
    setAlert(null);
    try {
      const result = await enqueueDraftBatch({
        allUndrafted: true,
        resumeId: selectedResumeId ? Number(selectedResumeId) : null,
        preferenceId: selectedPrefId ? Number(selectedPrefId) : null,
      });
      setQueueActive(true);
      setQueueSummary(
        `Queued ${result.queued} job${result.queued === 1 ? '' : 's'}. Drafts are generated one at a time and stay queued if Gemini rate-limits.`
      );
      setAlert({
        variant: 'info',
        message: `Queued ${result.queued} undrafted job${result.queued === 1 ? '' : 's'} for AI drafts. Each email still needs individual approval before sending.`,
      });
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to queue draft generation.',
      });
    } finally {
      setQueueing(false);
    }
  };

  const handleSaveEdit = async (app: ApplicationRecord) => {
    const edit = edits[app.id];
    if (!edit) return;

    setBusyId(app.id);
    setAlert(null);
    try {
      await updateApplicationDraft(app.id, {
        emailSubject: edit.emailSubject,
        emailBody: edit.emailBody,
        resumeId: edit.resumeId,
      });
      await loadAll();
      setAlert({
        variant: 'success',
        message:
          app.status === 'approved'
            ? 'Saved edits. Status returned to Pending Review so you can re-approve before sending.'
            : 'Saved draft edits.',
      });
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to save draft changes.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleApprove = async (app: ApplicationRecord, advanceAfter = false) => {
    setBusyId(app.id);
    setAlert(null);
    try {
      if (isDirty(app)) {
        const edit = edits[app.id];
        await updateApplicationDraft(app.id, {
          emailSubject: edit.emailSubject,
          emailBody: edit.emailBody,
          resumeId: edit.resumeId,
        });
      }
      await approveApplicationDraft(app.id);
      await loadAll();
      if (advanceAfter) {
        setActiveTab('pending_review');
        setAlert({
          variant: 'success',
          message: `Approved "${app.jobRole}" at ${app.companyName}.`,
        });
        moveToNextReview();
      } else {
        setActiveTab('approved');
        setAlert({
          variant: 'success',
          message: `Approved draft for "${app.jobRole}" at ${app.companyName}. Click "Send via Gmail" when ready to deliver.`,
        });
      }
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to approve draft.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmSend = async () => {
    if (!sendTarget) return;
    setSending(true);
    setAlert(null);
    try {
      const sentApp = await sendApprovedApplication(sendTarget.id);
      setSendTarget(null);
      await loadAll();
      setAlert({
        variant: 'success',
        message: `Sent application email for "${sentApp.jobRole}" at ${sentApp.companyName} to ${sentApp.hrEmail}.`,
      });
    } catch (err) {
      setSendTarget(null);
      await loadAll();
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to send email via Gmail.',
      });
    } finally {
      setSending(false);
    }
  };

  const handleRegenerate = async (app: ApplicationRecord) => {
    setBusyId(app.id);
    setAlert(null);
    try {
      await generateApplicationDraft({
        jobId: app.jobId,
        resumeId: edits[app.id]?.resumeId ?? app.resumeId,
        preferenceId: app.preferenceId,
        regenerate: true,
      });
      await loadAll();
      setActiveTab('pending_review');
      setAlert({
        variant: 'success',
        message: `Regenerated AI draft for "${app.jobRole}" at ${app.companyName}.`,
      });
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to regenerate draft.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSkip = async (app: ApplicationRecord, advanceAfter = false) => {
    setBusyId(app.id);
    setAlert(null);
    try {
      await rejectApplicationDraft(app.id);
      await loadAll();
      if (advanceAfter) {
        setAlert({
          variant: 'info',
          message: `Rejected "${app.jobRole}" at ${app.companyName}.`,
        });
        moveToNextReview();
      } else {
        setAlert({
          variant: 'info',
          message: `Marked "${app.jobRole}" at ${app.companyName} as skipped.`,
        });
      }
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to skip draft.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleApproveSelected = async () => {
    if (selectedPendingIds.length === 0) return;
    setBatchApproving(true);
    setAlert(null);
    try {
      const results = await approveApplicationDrafts(selectedPendingIds);
      const approvedIds = results.filter((result) => result.success).map((result) => result.id);
      const failures = results.filter((result) => !result.success);
      await loadAll();
      setSequentialReview(false);
      if (approvedIds.length > 0) {
        setActiveTab('approved');
        setSelectedApplicationIds(approvedIds);
      } else {
        setSelectedApplicationIds([]);
      }
      setAlert({
        variant: failures.length > 0 ? 'error' : 'success',
        message: `${approvedIds.length} approved; ${failures.length} could not be approved.${
          failures.length > 0
            ? ` ${failures.map((failure) => `#${failure.id}: ${failure.error}`).join(' ')}`
            : ''
        }`,
      });
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to approve selected drafts.',
      });
    } finally {
      setBatchApproving(false);
    }
  };

  const handleConfirmBatchSend = async () => {
    const ids = batchSendTargets.map((app) => app.id);
    if (ids.length === 0) return;
    setBatchSending(true);
    setAlert(null);
    try {
      const results = await sendApprovedApplications(ids);
      const sentCount = results.filter((result) => result.success).length;
      const failures = results.filter((result) => !result.success);
      setBatchSendTargets([]);
      setSelectedApplicationIds([]);
      setActiveTab('queue_all');
      await loadAll();
      setAlert({
        variant: failures.length > 0 ? 'error' : 'success',
        message: `${sentCount} email${sentCount === 1 ? '' : 's'} sent; ${failures.length} failed. Successful emails are recorded and will not be resent.${
          failures.length > 0
            ? ` ${failures.map((failure) => `#${failure.id}: ${failure.error}`).join(' ')}`
            : ''
        }`,
      });
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to send selected emails.',
      });
    } finally {
      setBatchSending(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setAlert(null);
    try {
      await deleteApplicationDraft(deleteTarget.id);
      const label = `${deleteTarget.jobRole} at ${deleteTarget.companyName}`;
      setDeleteTarget(null);
      await loadAll();
      setAlert({ variant: 'success', message: `Deleted draft for "${label}".` });
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to delete draft.',
      });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Email Review Queue"
        description="Inspect, edit, and explicitly approve each individual email before sending via Gmail with your PDF resume."
        actions={
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      {/* Strict Review & Send + Gmail Status Banners */}
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-sm text-emerald-950">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <div>
            <p className="font-medium">Mandatory Review &amp; Send</p>
            <p className="mt-0.5 text-xs text-emerald-800">
              AI drafts only verify facts from your resume. Every individual email requires your
              explicit approval and send confirmation.
            </p>
          </div>
        </div>

        <div
          className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            gmailStatus?.connected && !gmailStatus?.hasSendScope
              ? 'border-rose-200 bg-rose-50 text-rose-950'
              : gmailStatus?.connected
                ? 'border-indigo-200 bg-indigo-50/70 text-indigo-950'
                : 'border-amber-200 bg-amber-50 text-amber-950'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <Mail
              className={`mt-0.5 h-4 w-4 shrink-0 ${
                gmailStatus?.connected && !gmailStatus?.hasSendScope
                  ? 'text-rose-600'
                  : gmailStatus?.connected
                    ? 'text-indigo-600'
                    : 'text-amber-600'
              }`}
            />
            <div>
              <p className="font-medium">
                {gmailStatus?.connected && !gmailStatus?.hasSendScope
                  ? `Gmail Connected — Send Permission Missing`
                  : gmailStatus?.connected
                    ? `Gmail Connected (${gmailStatus.emailAddress || 'Authorized'})`
                    : 'Gmail Not Connected'}
              </p>
              <p className="mt-0.5 text-xs opacity-85">
                {gmailStatus?.connected && !gmailStatus?.hasSendScope
                  ? 'Your Gmail account is connected but lacks the gmail.send scope. Go to Settings and click "Reconnect & Grant Send Access".'
                  : gmailStatus?.connected
                    ? 'Approved emails can be delivered directly with your PDF resume attached.'
                    : 'Connect your Gmail account in Settings before sending approved emails.'}
              </p>
            </div>
          </div>
          {!gmailStatus?.connected || !gmailStatus?.hasSendScope ? (
            <Link
              href="/settings"
              className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium text-white ${
                gmailStatus?.connected && !gmailStatus?.hasSendScope
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-amber-600 hover:bg-amber-700'
              }`}
            >
              {gmailStatus?.connected && !gmailStatus?.hasSendScope ? 'Fix in Settings' : 'Connect'}
            </Link>
          ) : null}
        </div>
      </div>

      {alert ? (
        <AlertBanner
          variant={alert.variant}
          message={alert.message}
          onDismiss={() => setAlert(null)}
        />
      ) : null}

      {/* AI Draft Generator Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-indigo-600" />
          <h2 className="text-sm font-semibold text-slate-900">Generate AI Application Draft</h2>
        </div>
        <p className="mt-1 text-xs text-slate-600">
          Analyze a saved job description against your cached resume profile and create a tailored
          draft in Pending Review.
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <select
            aria-label="Select job"
            value={selectedJobId}
            onChange={(e) => setSelectedJobId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          >
            <option value="">
              {draftableJobs.length === 0
                ? 'No undrafted jobs available'
                : 'Select a saved job...'}
            </option>
            {draftableJobs.map((job) => (
              <option key={job.id} value={job.id}>
                {job.companyName} — {job.jobRole}
              </option>
            ))}
          </select>

          <select
            aria-label="Select resume"
            value={selectedResumeId}
            onChange={(e) => setSelectedResumeId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          >
            <option value="">
              {resumes.length === 0 ? 'No resumes uploaded' : 'Select PDF resume...'}
            </option>
            {resumes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.filename} {r.isDefault ? '(Default)' : ''}
              </option>
            ))}
          </select>

          <select
            aria-label="Select job preference"
            value={selectedPrefId}
            onChange={(e) => setSelectedPrefId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          >
            <option value="">No preference profile</option>
            {preferences.map((pref) => (
              <option key={pref.id} value={pref.id}>
                {pref.title}
              </option>
            ))}
          </select>

          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => void handleGenerate()}
              disabled={generating || queueing || !selectedJobId || resumes.length === 0}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4" />
              {generating ? 'Generating...' : 'Generate Draft'}
            </button>
            <button
              type="button"
              onClick={() => void handleQueueAll()}
              disabled={generating || queueing || resumes.length === 0 || draftableJobs.length === 0}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm font-medium text-indigo-800 hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <MailCheck className="h-4 w-4" />
              {queueing ? 'Queueing...' : `Queue All (${draftableJobs.length})`}
            </button>
          </div>
        </div>
        {queueSummary ? <p className="mt-3 text-xs text-slate-600">{queueSummary}</p> : null}
      </div>

      {/* Queue Tabs & Search */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'pending_review', label: `Pending Review (${counts.pending_review ?? 0})` },
              { id: 'approved', label: `Approved (${counts.approved ?? 0})` },
              { id: 'sending', label: `Sending (${counts.sending ?? 0})` },
              { id: 'failed', label: `Failed (${counts.failed ?? 0})` },
              {
                id: 'queue_all',
                label: `All Active (${
                  (counts.pending_review ?? 0) +
                  (counts.approved ?? 0) +
                  (counts.sending ?? 0) +
                  (counts.failed ?? 0)
                })`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === tab.id
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search company, role, HR email..."
            className="w-full rounded-lg border border-slate-300 py-1.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => (sequentialReview ? moveToNextReview() : startSequentialReview())}
            disabled={
              sequentialReview
                ? reviewSequence.length === 0
                : pendingReviewItems.length === 0
            }
            className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-800 hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Review Next
          </button>
          {sequentialReview ? (
            <>
              <span className="text-xs text-slate-600">
                Draft {Math.min(reviewIndex + 1, reviewSequence.length)} of {reviewSequence.length}
              </span>
              <button
                type="button"
                onClick={() => {
                  setSequentialReview(false);
                  setReviewSequence([]);
                  setReviewIndex(0);
                }}
                className="text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Exit sequential review
              </button>
            </>
          ) : null}
          <label className="inline-flex items-center gap-2 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={
                selectableItems.length > 0 &&
                selectableItems.every((app) => selectedApplicationIds.includes(app.id))
              }
              onChange={toggleSelectAllEligible}
              disabled={selectableItems.length === 0 || batchApproving || batchSending}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            Select All Eligible ({selectableItems.length})
          </label>
          <span className="text-xs text-slate-500">
            {selectedApplicationIds.length} selected
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleApproveSelected()}
            disabled={selectedPendingIds.length === 0 || batchApproving || batchSending}
            className="rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {batchApproving
              ? 'Approving...'
              : `Approve Selected (${selectedPendingIds.length})`}
          </button>
          <button
            type="button"
            onClick={() => setBatchSendTargets(selectedApprovedItems)}
            disabled={
              selectedApprovedItems.length === 0 ||
              batchApproving ||
              batchSending ||
              !gmailStatus?.connected ||
              !gmailStatus.hasSendScope
            }
            className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Send Approved Selected ({selectedApprovedItems.length})
          </button>
        </div>
      </div>

      {/* Queue List */}
      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 shadow-sm">
          Loading email review queue...
        </div>
      ) : visibleQueueItems.length === 0 ? (
        <EmptyState
          icon={MailCheck}
          title="No drafts in this view"
          description="Select a saved job above to generate a personalized draft, or switch tabs to view approved or failed items."
        />
      ) : (
        <div className="space-y-5">
          {visibleQueueItems.map((app) => {
            const edit = edits[app.id] ?? {
              emailSubject: app.emailSubject ?? '',
              emailBody: app.emailBody ?? '',
              resumeId: app.resumeId,
            };
            const dirty = isDirty(app);
            const busy = busyId === app.id;
            const showAnalysis = Boolean(expandedAnalysis[app.id]);
            const attachedResume = resumes.find((r) => r.id === edit.resumeId);
            const isSequentialCurrent = sequentialReview && currentReviewId === app.id;

            return (
              <div
                key={app.id}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                {/* Header */}
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      {(canBulkApprove(app) || canBulkSend(app)) ? (
                        <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
                          <input
                            type="checkbox"
                            checked={selectedApplicationIds.includes(app.id)}
                            onChange={() => toggleApplicationSelection(app.id)}
                            disabled={batchApproving || batchSending}
                            aria-label={`Select ${app.jobRole} at ${app.companyName}`}
                            className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                          />
                          Select
                        </label>
                      ) : null}
                      <h3 className="text-base font-semibold text-slate-900">
                        {app.jobRole} — {app.companyName}
                      </h3>
                      <StatusBadge status={app.status} />
                      {app.matchScore !== null ? (
                        <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
                          {app.matchScore}% Match
                          {app.matchAnalysis?.fitVerdict ? ` • ${app.matchAnalysis.fitVerdict}` : ''}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      To: <span className="font-medium text-slate-800">{app.hrEmail}</span>
                      {app.hrName ? ` (${app.hrName})` : ''}
                      {app.aiModel ? ` • Drafted with ${app.aiModel}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {app.matchAnalysis ? (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedAnalysis((prev) => ({ ...prev, [app.id]: !showAnalysis }))
                        }
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        {showAnalysis ? 'Hide Fit Analysis' : 'View Fit Analysis'}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void handleRegenerate(app)}
                      disabled={busy}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
                      Regenerate
                    </button>
                  </div>
                </div>

                {/* Error if previous send failed */}
                {app.status === 'failed' && app.errorMessage ? (
                  <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                    <div>
                      <span className="font-semibold">Previous delivery failed:</span>{' '}
                      {app.errorMessage}
                    </div>
                  </div>
                ) : null}

                {/* Expandable AI Match Analysis */}
                {showAnalysis && app.matchAnalysis ? (
                  <div className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
                    <p className="text-slate-700">{app.matchAnalysis.matchSummary}</p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <p className="font-semibold text-emerald-800">Matched Verified Skills</p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {app.matchAnalysis.matchedSkills.length > 0 ? (
                            app.matchAnalysis.matchedSkills.map((s) => (
                              <span
                                key={s}
                                className="rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-800"
                              >
                                {s}
                              </span>
                            ))
                          ) : (
                            <span className="text-slate-500">None listed</span>
                          )}
                        </div>
                      </div>
                      <div>
                        <p className="font-semibold text-amber-800">Missing / Unverified Skills</p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {app.matchAnalysis.missingSkills.length > 0 ? (
                            app.matchAnalysis.missingSkills.map((s) => (
                              <span
                                key={s}
                                className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800"
                              >
                                {s}
                              </span>
                            ))
                          ) : (
                            <span className="text-slate-500">None</span>
                          )}
                        </div>
                      </div>
                    </div>
                    {app.matchAnalysis.verifiedHighlightsUsed.length > 0 ? (
                      <div>
                        <p className="font-semibold text-slate-700">Verified Resume Facts Cited</p>
                        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-slate-600">
                          {app.matchAnalysis.verifiedHighlightsUsed.map((h, i) => (
                            <li key={i}>{h}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {/* Editable Email Fields */}
                <div className="mt-4 space-y-4">
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label
                        htmlFor={`subject-${app.id}`}
                        className="block text-xs font-medium text-slate-700"
                      >
                        Email Subject
                      </label>
                      <input
                        id={`subject-${app.id}`}
                        type="text"
                        value={edit.emailSubject}
                        onChange={(e) =>
                          setEdits((prev) => ({
                            ...prev,
                            [app.id]: { ...edit, emailSubject: e.target.value },
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor={`resume-${app.id}`}
                        className="flex items-center gap-1 text-xs font-medium text-slate-700"
                      >
                        <Paperclip className="h-3.5 w-3.5 text-slate-400" />
                        PDF Attachment
                      </label>
                      <select
                        id={`resume-${app.id}`}
                        value={edit.resumeId ?? ''}
                        onChange={(e) =>
                          setEdits((prev) => ({
                            ...prev,
                            [app.id]: {
                              ...edit,
                              resumeId: e.target.value ? Number(e.target.value) : null,
                            },
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                      >
                        <option value="">No resume attached</option>
                        {resumes.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.filename}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor={`body-${app.id}`}
                      className="block text-xs font-medium text-slate-700"
                    >
                      Email Body
                    </label>
                    <textarea
                      id={`body-${app.id}`}
                      rows={8}
                      value={edit.emailBody}
                      onChange={(e) =>
                        setEdits((prev) => ({
                          ...prev,
                          [app.id]: { ...edit, emailBody: e.target.value },
                        }))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    />
                  </div>
                </div>

                {/* Action Footer */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleSkip(app, isSequentialCurrent)}
                      disabled={busy}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      {isSequentialCurrent ? 'Reject & Next' : 'Skip'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(app)}
                      disabled={busy}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-60"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {dirty ? (
                      <button
                        type="button"
                        onClick={() => void handleSaveEdit(app)}
                        disabled={busy}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                      >
                        <Save className="h-3.5 w-3.5" />
                        Save Edits
                      </button>
                    ) : null}

                    {(app.status === 'pending_review' ||
                      app.status === 'rejected' ||
                      app.status === 'failed' ||
                      (app.status === 'approved' && dirty)) ? (
                      <button
                        type="button"
                        onClick={() => void handleApprove(app, isSequentialCurrent)}
                        disabled={busy || !edit.resumeId}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white shadow-sm hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {isSequentialCurrent
                          ? dirty
                            ? 'Save, Approve & Next'
                            : 'Approve & Next'
                          : dirty
                            ? 'Save & Approve'
                            : 'Approve Draft'}
                      </button>
                    ) : null}

                    {(app.status === 'approved' || (app.status === 'failed' && app.approvedAt)) &&
                    !dirty ? (
                      <button
                        type="button"
                        onClick={() => setSendTarget(app)}
                        disabled={busy || !gmailStatus?.connected || !attachedResume}
                        title={
                          !gmailStatus?.connected
                            ? 'Connect Gmail in Settings first'
                            : 'Confirm and send this approved email via Gmail'
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white shadow-sm hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        {app.status === 'failed' ? 'Retry Send' : 'Send via Gmail'}
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Explicit Single-Email Send Confirmation Modal */}
      {batchSendTargets.length > 0 ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm sending selected application emails"
        >
          <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                <Send className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Confirm &amp; Send {batchSendTargets.length} Approved Email
                  {batchSendTargets.length === 1 ? '' : 's'}
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  Emails will be sent sequentially via Gmail. Successful sends are recorded and
                  excluded from retries.
                </p>
              </div>
            </div>

            <ul className="mt-4 max-h-64 space-y-2 overflow-y-auto rounded-lg bg-slate-50 p-4 text-xs text-slate-700">
              {batchSendTargets.map((app) => (
                <li key={app.id} className="border-b border-slate-200 pb-2 last:border-0 last:pb-0">
                  <p className="font-semibold text-slate-900">
                    {app.jobRole} — {app.companyName}
                  </p>
                  <p>{app.hrName ? `${app.hrName} <${app.hrEmail}>` : app.hrEmail}</p>
                  <p>
                    Subject: {app.emailSubject || '—'} · Attachment: {app.resumeFilename || 'PDF resume'}
                  </p>
                </li>
              ))}
            </ul>

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setBatchSendTargets([])}
                disabled={batchSending}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmBatchSend()}
                disabled={batchSending}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
              >
                <Send className="h-4 w-4" />
                {batchSending ? 'Sending Sequentially...' : `Confirm & Send ${batchSendTargets.length}`}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {sendTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm sending application email"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                  <Send className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Confirm &amp; Send Email via Gmail
                  </h3>
                  <p className="mt-1 text-xs text-slate-600">
                    Please verify the recipient, subject, and PDF attachment before sending.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSendTarget(null)}
                disabled={sending}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2 rounded-lg bg-slate-50 p-4 text-xs text-slate-700">
              <p>
                <span className="font-semibold text-slate-900">To:</span>{' '}
                {sendTarget.hrName ? `${sendTarget.hrName} <${sendTarget.hrEmail}>` : sendTarget.hrEmail}
              </p>
              <p>
                <span className="font-semibold text-slate-900">From:</span>{' '}
                {gmailStatus?.emailAddress || 'Connected Gmail'}
              </p>
              <p>
                <span className="font-semibold text-slate-900">Subject:</span>{' '}
                {sendTarget.emailSubject}
              </p>
              <p>
                <span className="font-semibold text-slate-900">Attachment:</span>{' '}
                {sendTarget.resumeFilename || 'PDF Resume'}
              </p>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setSendTarget(null)}
                disabled={sending}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmSend()}
                disabled={sending}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
              >
                <Send className="h-4 w-4" />
                {sending ? 'Sending...' : 'Send Email Now'}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete Draft"
        description={
          deleteTarget
            ? `Are you sure you want to delete the draft for "${deleteTarget.jobRole}" at ${deleteTarget.companyName}?`
            : ''
        }
        loading={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
