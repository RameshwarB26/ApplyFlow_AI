import {
  ApplicationRecord,
  ApplicationsListResponse,
  ApplicationStatus,
  BulkImportExecuteResponse,
  BulkImportPreviewResponse,
  DashboardOverview,
  GeminiStatus,
  GmailConnectionStatus,
  HealthResponse,
  JobInput,
  JobPreferenceInput,
  JobPreferenceRecord,
  JobRecord,
  ResumeProfile,
  ResumeRecord,
} from '@/types';

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '') || 'http://localhost:5000';

export class ApiError extends Error {
  public readonly status: number;
  public readonly details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    cache: 'no-store',
    ...init,
  });

  const text = await response.text();
  let parsed: Record<string, unknown> | null = null;
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const message =
      (parsed && typeof parsed.error === 'string' && parsed.error) ||
      `API request failed (${response.status}): ${response.statusText}`;
    throw new ApiError(response.status, message, parsed?.details);
  }

  return (parsed ?? {}) as T;
}

// Health & Dashboard
export function getHealthStatus(): Promise<HealthResponse> {
  return requestJson<HealthResponse>('/api/health');
}

export function getDashboardOverview(): Promise<DashboardOverview> {
  return requestJson<DashboardOverview>('/api/dashboard');
}

// Resumes
export async function listResumes(): Promise<ResumeRecord[]> {
  const data = await requestJson<{ resumes: ResumeRecord[] }>('/api/resumes');
  return data.resumes;
}

export async function uploadResumeFile(
  file: File,
  setAsDefault: boolean
): Promise<ResumeRecord> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('setAsDefault', String(setAsDefault));

  const data = await requestJson<{ resume: ResumeRecord }>('/api/resumes', {
    method: 'POST',
    body: formData,
  });
  return data.resume;
}

export function analyzeResume(
  id: number,
  forceRefresh = false
): Promise<{ resume: ResumeRecord; profile: ResumeProfile; cached: boolean }> {
  return requestJson(`/api/resumes/${id}/analyze`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ forceRefresh }),
  });
}

export async function setDefaultResume(id: number): Promise<ResumeRecord> {
  const data = await requestJson<{ resume: ResumeRecord }>(`/api/resumes/${id}/default`, {
    method: 'PATCH',
  });
  return data.resume;
}

export async function deleteResume(id: number): Promise<void> {
  await requestJson<{ deleted: boolean }>(`/api/resumes/${id}`, {
    method: 'DELETE',
  });
}

export function getResumeFileUrl(id: number, download = false): string {
  return `${API_BASE_URL}/api/resumes/${id}/file${download ? '?download=1' : ''}`;
}

// Job Preferences
export async function listPreferences(): Promise<JobPreferenceRecord[]> {
  const data = await requestJson<{ preferences: JobPreferenceRecord[] }>('/api/preferences');
  return data.preferences;
}

export async function createPreference(
  input: JobPreferenceInput
): Promise<JobPreferenceRecord> {
  const data = await requestJson<{ preference: JobPreferenceRecord }>('/api/preferences', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return data.preference;
}

export async function updatePreference(
  id: number,
  input: JobPreferenceInput
): Promise<JobPreferenceRecord> {
  const data = await requestJson<{ preference: JobPreferenceRecord }>(`/api/preferences/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return data.preference;
}

export async function deletePreference(id: number): Promise<void> {
  await requestJson<{ deleted: boolean }>(`/api/preferences/${id}`, {
    method: 'DELETE',
  });
}

// Jobs (Manual CRUD + Listing)
export function listJobs(params?: {
  search?: string;
  source?: 'all' | 'manual' | 'bulk';
  page?: number;
  limit?: number;
}): Promise<{ jobs: JobRecord[]; total: number; page: number; limit: number }> {
  const query = new URLSearchParams();
  if (params?.search) query.set('search', params.search);
  if (params?.source && params.source !== 'all') query.set('source', params.source);
  if (params?.page) query.set('page', String(params.page));
  if (params?.limit) query.set('limit', String(params.limit));

  const qs = query.toString();
  return requestJson(`/api/jobs${qs ? `?${qs}` : ''}`);
}

export async function createJob(input: JobInput): Promise<JobRecord> {
  const data = await requestJson<{ job: JobRecord }>('/api/jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return data.job;
}

export async function updateJob(id: number, input: JobInput): Promise<JobRecord> {
  const data = await requestJson<{ job: JobRecord }>(`/api/jobs/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return data.job;
}

export async function deleteJob(id: number): Promise<void> {
  await requestJson<{ deleted: boolean }>(`/api/jobs/${id}`, {
    method: 'DELETE',
  });
}

// Bulk Import
export function getBulkTemplateUrl(): string {
  return `${API_BASE_URL}/api/jobs/bulk/template`;
}

export function previewBulkImport(file: File): Promise<BulkImportPreviewResponse> {
  const formData = new FormData();
  formData.append('file', file);
  return requestJson<BulkImportPreviewResponse>('/api/jobs/bulk/preview', {
    method: 'POST',
    body: formData,
  });
}

export function executeBulkImport(file: File): Promise<BulkImportExecuteResponse> {
  const formData = new FormData();
  formData.append('file', file);
  return requestJson<BulkImportExecuteResponse>('/api/jobs/bulk/import', {
    method: 'POST',
    body: formData,
  });
}

// Applications, AI Drafting, Review & Send
export function listApplications(params?: {
  status?: ApplicationStatus | 'all';
  search?: string;
  page?: number;
  limit?: number;
}): Promise<ApplicationsListResponse> {
  const query = new URLSearchParams();
  if (params?.status && params.status !== 'all') query.set('status', params.status);
  if (params?.search) query.set('search', params.search);
  if (params?.page) query.set('page', String(params.page));
  if (params?.limit) query.set('limit', String(params.limit));

  const qs = query.toString();
  return requestJson<ApplicationsListResponse>(`/api/applications${qs ? `?${qs}` : ''}`);
}

export interface DraftQueueItem {
  id: number;
  jobId: number;
  companyName: string;
  jobRole: string;
  status: 'queued' | 'processing' | 'completed' | 'deferred' | 'failed';
  attempts: number;
  lastError: string | null;
}

export interface DraftQueueSnapshot {
  counts: Record<'queued' | 'processing' | 'completed' | 'deferred' | 'failed', number>;
  active: DraftQueueItem[];
  running: boolean;
}

export function getDraftQueue(): Promise<DraftQueueSnapshot> {
  return requestJson<DraftQueueSnapshot>('/api/applications/queue');
}

export function enqueueDraftBatch(params: {
  jobIds?: number[];
  allUndrafted?: boolean;
  resumeId?: number | null;
  preferenceId?: number | null;
}): Promise<{ queued: number; jobIds: number[] }> {
  return requestJson('/api/applications/generate-batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export function generateApplicationDraft(params: {
  jobId: number;
  resumeId?: number | null;
  preferenceId?: number | null;
  regenerate?: boolean;
}): Promise<{ application: ApplicationRecord; profileCached: boolean }> {
  return requestJson('/api/applications/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export async function updateApplicationDraft(
  id: number,
  input: { emailSubject: string; emailBody: string; resumeId?: number | null }
): Promise<ApplicationRecord> {
  const data = await requestJson<{ application: ApplicationRecord }>(`/api/applications/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return data.application;
}

export async function approveApplicationDraft(id: number): Promise<ApplicationRecord> {
  const data = await requestJson<{ application: ApplicationRecord }>(
    `/api/applications/${id}/approve`,
    { method: 'PATCH' }
  );
  return data.application;
}

export interface BatchApplicationActionResult {
  id: number;
  success: boolean;
  error?: string;
}

export async function approveApplicationDrafts(
  applicationIds: number[]
): Promise<BatchApplicationActionResult[]> {
  const data = await requestJson<{ results: BatchApplicationActionResult[] }>(
    '/api/applications/approve-batch',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ applicationIds }),
    }
  );
  return data.results;
}

export async function rejectApplicationDraft(id: number): Promise<ApplicationRecord> {
  const data = await requestJson<{ application: ApplicationRecord }>(
    `/api/applications/${id}/reject`,
    { method: 'PATCH' }
  );
  return data.application;
}

export async function sendApprovedApplication(id: number): Promise<ApplicationRecord> {
  const data = await requestJson<{ application: ApplicationRecord }>(
    `/api/applications/${id}/send`,
    { method: 'POST' }
  );
  return data.application;
}

export async function sendApprovedApplications(
  applicationIds: number[]
): Promise<BatchApplicationActionResult[]> {
  const data = await requestJson<{ results: BatchApplicationActionResult[] }>(
    '/api/applications/send-batch',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ applicationIds }),
    }
  );
  return data.results;
}

export async function deleteApplicationDraft(id: number): Promise<void> {
  await requestJson<{ deleted: boolean }>(`/api/applications/${id}`, {
    method: 'DELETE',
  });
}

// Auth / Gmail OAuth2 & Gemini Status
export function getOAuthStatus(): Promise<{
  gmail: GmailConnectionStatus;
  gemini: GeminiStatus;
}> {
  return requestJson('/api/auth/google/status');
}

export async function getGoogleAuthUrl(): Promise<string> {
  const data = await requestJson<{ authUrl: string }>('/api/auth/google?format=json');
  return data.authUrl;
}

export async function disconnectGoogle(): Promise<void> {
  await requestJson<{ disconnected: boolean }>('/api/auth/google/disconnect', {
    method: 'POST',
  });
}
