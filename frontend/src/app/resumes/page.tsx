'use client';

import { DragEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  FileText,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import {
  analyzeResume,
  deleteResume,
  getResumeFileUrl,
  listResumes,
  setDefaultResume,
  uploadResumeFile,
} from '@/lib/api';
import { ResumeRecord } from '@/types';

const MAX_SIZE_BYTES = 5 * 1024 * 1024;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

export default function ResumeManagerPage() {
  const [resumes, setResumes] = useState<ResumeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [actionId, setActionId] = useState<number | null>(null);
  const [setAsDefault, setSetAsDefault] = useState(true);
  const [dragActive, setDragActive] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [alert, setAlert] = useState<{ variant: 'success' | 'error'; message: string } | null>(
    null
  );
  const [previewResume, setPreviewResume] = useState<ResumeRecord | null>(null);
  const [profileModalResume, setProfileModalResume] = useState<ResumeRecord | null>(null);
  const [analyzingId, setAnalyzingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ResumeRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadResumes = async () => {
    setLoading(true);
    try {
      const items = await listResumes();
      setResumes(items);
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to load resumes.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadResumes();
  }, []);

  const handleUpload = async (file: File | undefined) => {
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setAlert({ variant: 'error', message: 'Only PDF (.pdf) files are allowed.' });
      return;
    }
    if (file.size === 0) {
      setAlert({ variant: 'error', message: 'The selected PDF file is empty.' });
      return;
    }
    if (file.size > MAX_SIZE_BYTES) {
      setAlert({ variant: 'error', message: 'PDF file exceeds the 5 MB size limit.' });
      return;
    }

    setUploading(true);
    setAlert(null);
    try {
      const created = await uploadResumeFile(file, setAsDefault);
      await loadResumes();
      setAlert({
        variant: 'success',
        message: `Uploaded "${created.filename}"${created.isDefault ? ' and set as default resume' : ''}.`,
      });
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to upload resume.',
      });
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files?.[0];
    void handleUpload(file);
  };

  const handleSetDefault = async (resume: ResumeRecord) => {
    setActionId(resume.id);
    setAlert(null);
    try {
      await setDefaultResume(resume.id);
      await loadResumes();
      setAlert({
        variant: 'success',
        message: `"${resume.filename}" is now your default resume.`,
      });
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to update default resume.',
      });
    } finally {
      setActionId(null);
    }
  };

  const handleOpenProfile = async (resume: ResumeRecord, forceRefresh = false) => {
    if (!forceRefresh && resume.profileAnalyzed && resume.profile) {
      setProfileModalResume(resume);
      return;
    }

    setAnalyzingId(resume.id);
    setAlert(null);
    try {
      const result = await analyzeResume(resume.id, forceRefresh);
      await loadResumes();
      setProfileModalResume(result.resume);
      setAlert({
        variant: 'success',
        message: result.cached
          ? `Loaded cached resume profile for "${result.resume.filename}".`
          : `Analyzed and cached verified profile for "${result.resume.filename}".`,
      });
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to analyze resume with Gemini.',
      });
    } finally {
      setAnalyzingId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setAlert(null);
    try {
      await deleteResume(deleteTarget.id);
      if (previewResume?.id === deleteTarget.id) {
        setPreviewResume(null);
      }
      const deletedName = deleteTarget.filename;
      setDeleteTarget(null);
      await loadResumes();
      setAlert({
        variant: 'success',
        message: `Deleted resume "${deletedName}".`,
      });
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to delete resume.',
      });
    } finally {
      setDeleting(false);
    }
  };

  const filteredResumes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return resumes;
    return resumes.filter((item) => item.filename.toLowerCase().includes(q));
  }, [resumes, searchQuery]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Resume Manager"
        description="Upload and manage your PDF resumes. Set one default resume to attach to approved applications."
      />

      {alert ? (
        <AlertBanner
          variant={alert.variant}
          message={alert.message}
          onDismiss={() => setAlert(null)}
        />
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Upload Card */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-base font-semibold text-slate-900">Upload PDF Resume</h2>
          <p className="mt-1 text-xs text-slate-600">
            PDF only, up to 5 MB. Files are validated by signature and stored securely on the
            server.
          </p>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`mt-4 flex flex-col items-center rounded-xl border-2 border-dashed px-4 py-8 text-center transition-colors ${
              dragActive
                ? 'border-indigo-500 bg-indigo-50/70'
                : 'border-slate-300 bg-slate-50/70'
            }`}
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-indigo-600 shadow-sm ring-1 ring-slate-200">
              <Upload className="h-5 w-5" />
            </div>
            <p className="mt-3 text-sm font-medium text-slate-800">
              Drag &amp; drop your PDF here
            </p>
            <p className="mt-1 text-xs text-slate-500">or choose a file from your device</p>

            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,application/pdf"
              onChange={(e) => void handleUpload(e.target.files?.[0])}
              className="hidden"
              id="resume-upload-input"
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="mt-4 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-medium text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
            >
              <Upload className="h-3.5 w-3.5" />
              {uploading ? 'Uploading...' : 'Select PDF File'}
            </button>
          </div>

          <label className="mt-4 flex cursor-pointer items-center gap-2.5 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={setAsDefault}
              onChange={(e) => setSetAsDefault(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            Set as default resume after upload
          </label>
        </div>

        {/* Resume List */}
        <div className="space-y-4 lg:col-span-2">
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Saved Resumes ({resumes.length})
              </h2>
              <p className="text-xs text-slate-500">
                Preview, download, or switch your active default resume.
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter by filename..."
                className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
          </div>

          {loading ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 shadow-sm">
              Loading resumes...
            </div>
          ) : filteredResumes.length === 0 ? (
            <EmptyState
              icon={FileText}
              title={resumes.length === 0 ? 'No resumes uploaded yet' : 'No matching resumes'}
              description={
                resumes.length === 0
                  ? 'Upload your first PDF resume on the left to store it securely and mark it as default.'
                  : 'Try clearing the filename filter to view all uploaded resumes.'
              }
            />
          ) : (
            <div className="space-y-3">
              {filteredResumes.map((resume) => (
                <div
                  key={resume.id}
                  className={`flex flex-col justify-between gap-4 rounded-xl border bg-white p-4 shadow-sm sm:flex-row sm:items-center ${
                    resume.isDefault ? 'border-indigo-300 ring-1 ring-indigo-100' : 'border-slate-200'
                  }`}
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                        resume.isDefault
                          ? 'bg-indigo-50 text-indigo-600'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      <FileText className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-semibold text-slate-900">
                          {resume.filename}
                        </p>
                        {resume.isDefault ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200">
                            <CheckCircle2 className="h-3 w-3" />
                            Default
                          </span>
                        ) : null}
                        {resume.profileAnalyzed ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700 ring-1 ring-inset ring-indigo-200">
                            <Sparkles className="h-3 w-3" />
                            Profile Cached
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                            Not Analyzed
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-slate-500">
                        {formatFileSize(resume.fileSize)} &middot; Uploaded {formatDate(resume.createdAt)}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleOpenProfile(resume, false)}
                      disabled={analyzingId === resume.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-60"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {analyzingId === resume.id
                        ? 'Analyzing...'
                        : resume.profileAnalyzed
                          ? 'View Profile'
                          : 'Analyze Profile'}
                    </button>

                    {!resume.isDefault ? (
                      <button
                        type="button"
                        onClick={() => void handleSetDefault(resume)}
                        disabled={actionId === resume.id}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
                      >
                        <Star className="h-3.5 w-3.5" />
                        {actionId === resume.id ? 'Updating...' : 'Set Default'}
                      </button>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => setPreviewResume(resume)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Preview
                    </button>

                    <a
                      href={getResumeFileUrl(resume.id, true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </a>

                    <button
                      type="button"
                      onClick={() => setDeleteTarget(resume)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* PDF Preview Modal */}
      {previewResume ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={`Preview ${previewResume.filename}`}
        >
          <div className="flex h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">{previewResume.filename}</h3>
                <p className="text-xs text-slate-500">{formatFileSize(previewResume.fileSize)}</p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={getResumeFileUrl(previewResume.id, true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewResume(null)}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                  aria-label="Close preview"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <iframe
              src={getResumeFileUrl(previewResume.id, false)}
              title={`PDF Preview - ${previewResume.filename}`}
              className="h-full w-full flex-1 bg-slate-100"
            />
          </div>
        </div>
      ) : null}

      {/* Cached AI Resume Profile Modal */}
      {profileModalResume?.profile ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={`Verified profile for ${profileModalResume.filename}`}
        >
          <div className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Verified Resume Profile — {profileModalResume.filename}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Cached using {profileModalResume.profileModel || 'Gemini Flash'}
                  {profileModalResume.profileAnalyzedAt
                    ? ` • Analyzed ${formatDate(profileModalResume.profileAnalyzedAt)}`
                    : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleOpenProfile(profileModalResume, true)}
                  disabled={analyzingId === profileModalResume.id}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${
                      analyzingId === profileModalResume.id ? 'animate-spin' : ''
                    }`}
                  />
                  {analyzingId === profileModalResume.id ? 'Re-analyzing...' : 'Re-analyze'}
                </button>
                <button
                  type="button"
                  onClick={() => setProfileModalResume(null)}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                  aria-label="Close profile modal"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="mt-4 space-y-5 text-sm">
              <div className="grid gap-3 rounded-lg bg-slate-50 p-4 sm:grid-cols-2">
                <div>
                  <p className="text-xs font-medium text-slate-500">Candidate</p>
                  <p className="mt-0.5 font-medium text-slate-900">
                    {profileModalResume.profile.candidateName || 'Not specified'}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-500">Contact</p>
                  <p className="mt-0.5 text-slate-800">
                    {[profileModalResume.profile.email, profileModalResume.profile.phone]
                      .filter(Boolean)
                      .join(' • ') || 'Not specified'}
                  </p>
                </div>
              </div>

              {profileModalResume.profile.summary ? (
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Summary
                  </h4>
                  <p className="mt-1.5 leading-relaxed text-slate-700">
                    {profileModalResume.profile.summary}
                  </p>
                </div>
              ) : null}

              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Verified Skills ({profileModalResume.profile.skills.length})
                </h4>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {profileModalResume.profile.skills.map((skill) => (
                    <span
                      key={skill}
                      className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700"
                    >
                      {skill}
                    </span>
                  ))}
                </div>
              </div>

              {profileModalResume.profile.experience.length > 0 ? (
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Experience
                  </h4>
                  <div className="mt-2 space-y-3">
                    {profileModalResume.profile.experience.map((exp, idx) => (
                      <div key={idx} className="rounded-lg border border-slate-200 p-3">
                        <p className="font-semibold text-slate-900">
                          {exp.role} — {exp.company}
                        </p>
                        {exp.duration ? (
                          <p className="text-xs text-slate-500">{exp.duration}</p>
                        ) : null}
                        {exp.highlights.length > 0 ? (
                          <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-slate-700">
                            {exp.highlights.map((h, i) => (
                              <li key={i}>{h}</li>
                            ))}
                          </ul>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {profileModalResume.profile.projects.length > 0 ? (
                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Projects
                  </h4>
                  <div className="mt-2 space-y-2.5">
                    {profileModalResume.profile.projects.map((proj, idx) => (
                      <div key={idx} className="rounded-lg border border-slate-200 p-3">
                        <p className="font-semibold text-slate-900">{proj.name}</p>
                        {proj.technologies.length > 0 ? (
                          <p className="text-xs text-indigo-700">
                            {proj.technologies.join(', ')}
                          </p>
                        ) : null}
                        {proj.highlights.length > 0 ? (
                          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-700">
                            {proj.highlights.map((h, i) => (
                              <li key={i}>{h}</li>
                            ))}
                          </ul>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete Resume"
        description={
          deleteTarget
            ? `Are you sure you want to permanently delete "${deleteTarget.filename}"?`
            : ''
        }
        loading={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
