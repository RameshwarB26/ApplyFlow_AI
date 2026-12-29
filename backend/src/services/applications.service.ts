import fs from 'fs';
import { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { pool } from '../config/db';
import {
  ApplicationRecord,
  ApplicationStatus,
  JobPreferenceRecord,
  MatchAnalysis,
} from '../types';
import { HttpError } from '../utils/httpError';
import {
  isValidEmail,
  normalizeEmail,
  normalizeText,
  normalizeUrl,
  validatePdfFile,
} from '../utils/validation';
import { generateApplicationEmailWithGemini } from './gemini.service';
import { sendEmailViaGmail } from './gmail.service';
import { getJobById } from './jobs.service';
import { listPreferences } from './preferences.service';
import {
  analyzeAndCacheResume,
  getDefaultResume,
  getResumeById,
  getResumeFileInfo,
} from './resume.service';

interface ApplicationRow extends RowDataPacket {
  id: number;
  job_id: number;
  resume_id: number | null;
  resume_filename: string | null;
  preference_id: number | null;
  company_name: string;
  hr_name: string | null;
  hr_email: string;
  role_title: string;
  job_url: string | null;
  location: string | null;
  source: 'manual' | 'bulk';
  normalized_company: string;
  normalized_role: string;
  normalized_hr_email: string;
  normalized_job_url: string | null;
  status: ApplicationStatus;
  match_score: number | null;
  match_analysis: unknown;
  email_subject: string | null;
  email_body: string | null;
  ai_model: string | null;
  generated_at: Date | null;
  approved_at: Date | null;
  sent_at: Date | null;
  gmail_message_id: string | null;
  gmail_thread_id: string | null;
  sent_to_email: string | null;
  error_message: string | null;
  created_at: Date;
  updated_at: Date;
}

interface SentCandidateRow extends RowDataPacket {
  id: number;
  job_id: number;
  company_name: string;
  role_title: string;
  hr_email: string;
  job_url: string | null;
  normalized_company: string;
  normalized_role: string;
  normalized_hr_email: string;
  normalized_job_url: string | null;
  status: 'sending' | 'sent';
  sent_at: Date | null;
}

function parseMatchAnalysis(raw: unknown): MatchAnalysis | null {
  if (!raw) return null;
  if (typeof raw === 'object') return raw as MatchAnalysis;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as MatchAnalysis;
    } catch {
      return null;
    }
  }
  return null;
}

function toApplicationRecord(row: ApplicationRow): ApplicationRecord {
  return {
    id: row.id,
    jobId: row.job_id,
    resumeId: row.resume_id ?? null,
    resumeFilename: row.resume_filename ?? null,
    preferenceId: row.preference_id ?? null,
    companyName: row.company_name,
    hrName: row.hr_name ?? null,
    hrEmail: row.hr_email,
    jobRole: row.role_title,
    jobUrl: row.job_url ?? null,
    location: row.location ?? null,
    source: row.source,
    status: row.status,
    matchScore: row.match_score !== null ? Number(row.match_score) : null,
    matchAnalysis: parseMatchAnalysis(row.match_analysis),
    emailSubject: row.email_subject ?? null,
    emailBody: row.email_body ?? null,
    aiModel: row.ai_model ?? null,
    generatedAt: row.generated_at ? row.generated_at.toISOString() : null,
    approvedAt: row.approved_at ? row.approved_at.toISOString() : null,
    sentAt: row.sent_at ? row.sent_at.toISOString() : null,
    gmailMessageId: row.gmail_message_id ?? null,
    gmailThreadId: row.gmail_thread_id ?? null,
    sentToEmail: row.sent_to_email ?? null,
    errorMessage: row.error_message ?? null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

const APPLICATION_SELECT_SQL = `
  SELECT
    a.id, a.job_id, a.resume_id, r.filename AS resume_filename, a.preference_id,
    j.company_name, j.hr_name, j.hr_email, j.role_title, j.job_url, j.location, j.source,
    j.normalized_company, j.normalized_role, j.normalized_hr_email, j.normalized_job_url,
    a.status, a.match_score, a.match_analysis, a.email_subject, a.email_body,
    a.ai_model, a.generated_at, a.approved_at, a.sent_at,
    a.gmail_message_id, a.gmail_thread_id, a.sent_to_email, a.error_message,
    a.created_at, a.updated_at
  FROM applications a
  INNER JOIN jobs j ON j.id = a.job_id
  LEFT JOIN resumes r ON r.id = a.resume_id
`;

async function getApplicationRowById(
  executor: Pool | PoolConnection,
  id: number
): Promise<ApplicationRow> {
  const [rows] = await executor.query<ApplicationRow[]>(
    `${APPLICATION_SELECT_SQL} WHERE a.id = ? LIMIT 1`,
    [id]
  );
  if (rows.length === 0) {
    throw new HttpError(404, 'Application record not found.');
  }
  return rows[0];
}

async function ensureNoDuplicateSentApplication(
  executor: Pool | PoolConnection,
  params: {
    jobId: number;
    companyName: string;
    jobRole: string;
    hrEmail: string;
    jobUrl: string | null;
    excludeApplicationId?: number;
  }
): Promise<void> {
  const normCompany = normalizeText(params.companyName);
  const normRole = normalizeText(params.jobRole);
  const normEmail = normalizeEmail(params.hrEmail);
  const normUrl = normalizeUrl(params.jobUrl);

  const queryParams: unknown[] = [params.jobId, normCompany];
  let urlClause = '';
  if (normUrl) {
    urlClause = 'OR j.normalized_job_url = ?';
    queryParams.push(normUrl);
  }

  let excludeClause = '';
  if (params.excludeApplicationId !== undefined) {
    excludeClause = 'AND a.id <> ?';
    queryParams.push(params.excludeApplicationId);
  }

  const [sentRows] = await executor.query<SentCandidateRow[]>(
    `SELECT a.id, a.job_id, a.sent_at,
            j.company_name, j.role_title, j.hr_email, j.job_url,
            j.normalized_company, j.normalized_role, j.normalized_hr_email, j.normalized_job_url,
            a.status
     FROM applications a
     INNER JOIN jobs j ON j.id = a.job_id
     WHERE a.status IN ('sending', 'sent')
       AND (a.job_id = ? OR j.normalized_company = ? ${urlClause})
       ${excludeClause}`,
    queryParams
  );

  for (const row of sentRows) {
    const rowCompany = row.normalized_company || normalizeText(row.company_name);
    const rowRole = row.normalized_role || normalizeText(row.role_title);
    const rowEmail = row.normalized_hr_email || normalizeEmail(row.hr_email);
    const rowUrl = row.normalized_job_url ?? normalizeUrl(row.job_url);

    const sameJob = row.job_id === params.jobId;
    const sameUrlAndCompany =
      Boolean(normUrl && rowUrl && normUrl === rowUrl && normCompany === rowCompany);
    const sameRoleAndContact =
      normCompany === rowCompany &&
      normRole === rowRole &&
      (normEmail === rowEmail || (normUrl !== null && rowUrl !== null && normUrl === rowUrl));

    if (sameJob || sameUrlAndCompany || sameRoleAndContact) {
      const deliveryState =
        row.status === 'sending'
          ? 'is currently being sent'
          : `was already sent on ${row.sent_at ? row.sent_at.toISOString().split('T')[0] : 'an earlier date'}`;
      throw new HttpError(
        409,
        `Duplicate-send blocked: an application for "${row.role_title}" at ${row.company_name} ${deliveryState} (application #${row.id}).`,
        { existingApplicationId: row.id }
      );
    }
  }
}

export async function listApplications(options: {
  status?: string;
  search?: string;
  page?: number;
  limit?: number;
}): Promise<{
  applications: ApplicationRecord[];
  total: number;
  page: number;
  limit: number;
  counts: Record<ApplicationStatus | 'all', number>;
}> {
  const validStatuses = new Set<ApplicationStatus>([
    'pending_review',
    'approved',
    'sending',
    'sent',
    'rejected',
    'failed',
  ]);
  const statusFilter =
    options.status && validStatuses.has(options.status as ApplicationStatus)
      ? (options.status as ApplicationStatus)
      : undefined;
  const search = (options.search ?? '').trim();
  const page = Math.max(1, Number(options.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(options.limit) || 25));
  const offset = (page - 1) * limit;

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (statusFilter) {
    conditions.push('a.status = ?');
    params.push(statusFilter);
  }

  if (search) {
    const like = `%${search}%`;
    conditions.push(
      '(j.company_name LIKE ? OR j.role_title LIKE ? OR j.hr_email LIKE ? OR COALESCE(a.email_subject, "") LIKE ?)'
    );
    params.push(like, like, like, like);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [countRows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS total
     FROM applications a
     INNER JOIN jobs j ON j.id = a.job_id
     ${whereSql}`,
    params
  );
  const total = Number(countRows[0]?.total ?? 0);

  const [statusRows] = await pool.query<RowDataPacket[]>(`
    SELECT status, COUNT(*) AS cnt FROM applications GROUP BY status
  `);
  const counts: Record<ApplicationStatus | 'all', number> = {
    all: 0,
    pending_review: 0,
    approved: 0,
    sending: 0,
    sent: 0,
    rejected: 0,
    failed: 0,
  };
  for (const row of statusRows) {
    const st = row.status as ApplicationStatus;
    const cnt = Number(row.cnt ?? 0);
    if (st in counts) {
      counts[st] = cnt;
      counts.all += cnt;
    }
  }

  const [rows] = await pool.query<ApplicationRow[]>(
    `${APPLICATION_SELECT_SQL}
     ${whereSql}
     ORDER BY a.updated_at DESC, a.id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return {
    applications: rows.map(toApplicationRecord),
    total,
    page,
    limit,
    counts,
  };
}

export async function generateDraftForJob(input: {
  jobId: number;
  resumeId?: number | null;
  preferenceId?: number | null;
  regenerate?: boolean;
}): Promise<{ application: ApplicationRecord; profileCached: boolean }> {
  const jobId = Number(input.jobId);
  if (!Number.isInteger(jobId) || jobId <= 0) {
    throw new HttpError(400, 'A valid jobId is required.');
  }

  const job = await getJobById(jobId);

  await ensureNoDuplicateSentApplication(pool, {
    jobId: job.id,
    companyName: job.companyName,
    jobRole: job.jobRole,
    hrEmail: job.hrEmail,
    jobUrl: job.jobUrl,
  });

  const [existingRows] = await pool.query<ApplicationRow[]>(
    `${APPLICATION_SELECT_SQL} WHERE a.job_id = ? ORDER BY a.created_at DESC LIMIT 1`,
    [job.id]
  );
  const existing = existingRows[0];

  if (existing?.status === 'sending') {
    throw new HttpError(409, 'This application is currently being sent and cannot be regenerated.');
  }

  if (existing && !input.regenerate && existing.status !== 'rejected') {
    throw new HttpError(
      409,
      `A draft (#${existing.id}) already exists for "${job.jobRole}" at ${job.companyName}. Review it in the Email Review Queue or click Regenerate.`,
      { existingApplicationId: existing.id }
    );
  }

  const selectedResume = input.resumeId
    ? await getResumeById(Number(input.resumeId))
    : await getDefaultResume();

  if (!selectedResume) {
    throw new HttpError(
      400,
      'No default PDF resume found. Please upload and set a default resume in Resume Manager first.'
    );
  }

  let selectedPreference: JobPreferenceRecord | null = null;
  const allPreferences = await listPreferences();
  if (input.preferenceId) {
    selectedPreference =
      allPreferences.find((pref) => pref.id === Number(input.preferenceId)) ?? null;
    if (!selectedPreference) {
      throw new HttpError(404, 'Selected job preference profile was not found.');
    }
  } else if (allPreferences.length > 0) {
    selectedPreference = allPreferences[0];
  }

  // Analyze and cache resume profile if not already cached for this PDF hash
  const { profile, cached } = await analyzeAndCacheResume(selectedResume.id, false);

  const generated = await generateApplicationEmailWithGemini({
    resumeProfile: profile,
    job,
    preference: selectedPreference,
  });

  if (existing && existing.status !== 'sent') {
    const [updateResult] = await pool.query<ResultSetHeader>(
      `UPDATE applications
       SET resume_id = ?, preference_id = ?, status = 'pending_review',
           match_score = ?, match_analysis = ?, email_subject = ?, email_body = ?,
           ai_model = ?, generated_at = NOW(), approved_at = NULL, error_message = NULL
       WHERE id = ? AND status NOT IN ('sending', 'sent')`,
      [
        selectedResume.id,
        selectedPreference ? selectedPreference.id : null,
        generated.matchScore,
        JSON.stringify(generated.matchAnalysis),
        generated.emailSubject,
        generated.emailBody,
        generated.aiModel,
        existing.id,
      ]
    );
    if (updateResult.affectedRows !== 1) {
      throw new HttpError(409, 'This application is being sent and cannot be regenerated.');
    }
    const updatedRow = await getApplicationRowById(pool, existing.id);
    return { application: toApplicationRecord(updatedRow), profileCached: cached };
  }

  const [insertResult] = await pool.query<ResultSetHeader>(
    `INSERT INTO applications (
       job_id, resume_id, preference_id, status, match_score, match_analysis,
       email_subject, email_body, ai_model, generated_at
     ) VALUES (?, ?, ?, 'pending_review', ?, ?, ?, ?, ?, NOW())`,
    [
      job.id,
      selectedResume.id,
      selectedPreference ? selectedPreference.id : null,
      generated.matchScore,
      JSON.stringify(generated.matchAnalysis),
      generated.emailSubject,
      generated.emailBody,
      generated.aiModel,
    ]
  );

  const createdRow = await getApplicationRowById(pool, insertResult.insertId);
  return { application: toApplicationRecord(createdRow), profileCached: cached };
}

export async function updateApplicationDraft(
  id: number,
  input: {
    emailSubject: string;
    emailBody: string;
    resumeId?: number | null;
  }
): Promise<ApplicationRecord> {
  const existing = await getApplicationRowById(pool, id);
  if (existing.status === 'sent' || existing.status === 'sending') {
    throw new HttpError(400, 'Sending or sent applications cannot be edited.');
  }

  const emailSubject = (input.emailSubject ?? '').trim();
  const emailBody = (input.emailBody ?? '').trim();

  if (!emailSubject) {
    throw new HttpError(400, 'Email subject is required.');
  }
  if (emailSubject.length > 500) {
    throw new HttpError(400, 'Email subject must be 500 characters or fewer.');
  }
  if (!emailBody) {
    throw new HttpError(400, 'Email body is required.');
  }

  let resumeId = existing.resume_id;
  if (input.resumeId !== undefined && input.resumeId !== null) {
    const resume = await getResumeById(Number(input.resumeId));
    resumeId = resume.id;
  }

  // Any edit resets approval so the user must explicitly approve the edited version
  const [updateResult] = await pool.query<ResultSetHeader>(
    `UPDATE applications
     SET email_subject = ?, email_body = ?, resume_id = ?,
         status = 'pending_review', approved_at = NULL, error_message = NULL
     WHERE id = ? AND status NOT IN ('sending', 'sent')`,
    [emailSubject, emailBody, resumeId, id]
  );
  if (updateResult.affectedRows !== 1) {
    throw new HttpError(409, 'This application is being sent and cannot be edited.');
  }

  const updated = await getApplicationRowById(pool, id);
  return toApplicationRecord(updated);
}

export async function approveApplicationDraft(id: number): Promise<ApplicationRecord> {
  const existing = await getApplicationRowById(pool, id);

  if (existing.status === 'sent' || existing.status === 'sending') {
    throw new HttpError(409, 'This application is already being sent or has already been sent.');
  }
  if (!existing.generated_at || !existing.ai_model) {
    throw new HttpError(400, 'Only successfully generated application drafts can be approved.');
  }
  if (!isValidEmail(existing.hr_email)) {
    throw new HttpError(400, 'A valid recipient email is required before approving this draft.');
  }
  if (!existing.email_subject?.trim() || !existing.email_body?.trim()) {
    throw new HttpError(400, 'Both email subject and body must be filled before approving.');
  }
  if (!existing.resume_id) {
    throw new HttpError(400, 'Please attach a PDF resume before approving this draft.');
  }

  const fileInfo = await getResumeFileInfo(existing.resume_id);
  const pdfBuffer = await fs.promises.readFile(fileInfo.absolutePath);
  const pdfValidation = validatePdfFile(pdfBuffer, fileInfo.downloadName, 'application/pdf');
  if (!pdfValidation.valid) {
    throw new HttpError(400, pdfValidation.error || 'The attached resume is not a valid PDF.');
  }

  await ensureNoDuplicateSentApplication(pool, {
    jobId: existing.job_id,
    companyName: existing.company_name,
    jobRole: existing.role_title,
    hrEmail: existing.hr_email,
    jobUrl: existing.job_url,
    excludeApplicationId: existing.id,
  });

  const [updateResult] = await pool.query<ResultSetHeader>(
    `UPDATE applications
     SET status = 'approved', approved_at = NOW(), error_message = NULL
     WHERE id = ? AND status IN ('pending_review', 'approved', 'rejected', 'failed')`,
    [id]
  );
  if (updateResult.affectedRows !== 1) {
    throw new HttpError(409, 'This application is being sent or has already been sent.');
  }

  const updated = await getApplicationRowById(pool, id);
  return toApplicationRecord(updated);
}

export async function rejectApplicationDraft(id: number): Promise<ApplicationRecord> {
  const existing = await getApplicationRowById(pool, id);
  if (existing.status === 'sent' || existing.status === 'sending') {
    throw new HttpError(400, 'Sending or sent applications cannot be marked as skipped.');
  }

  const [updateResult] = await pool.query<ResultSetHeader>(
    `UPDATE applications
     SET status = 'rejected', approved_at = NULL, error_message = NULL
     WHERE id = ? AND status NOT IN ('sending', 'sent')`,
    [id]
  );
  if (updateResult.affectedRows !== 1) {
    throw new HttpError(409, 'This application is being sent or has already been sent.');
  }

  const updated = await getApplicationRowById(pool, id);
  return toApplicationRecord(updated);
}

export async function sendApprovedApplication(
  id: number,
  sendEmail: typeof sendEmailViaGmail = sendEmailViaGmail
): Promise<ApplicationRecord> {
  const connection = await pool.getConnection();
  let sendDetails: {
    toEmail: string;
    toName: string | null;
    subject: string;
    body: string;
    attachment: { filename: string; content: Buffer };
  };

  try {
    await connection.beginTransaction();

    const [lockedRows] = await connection.query<ApplicationRow[]>(
      `${APPLICATION_SELECT_SQL} WHERE a.id = ? FOR UPDATE`,
      [id]
    );
    if (lockedRows.length === 0) {
      throw new HttpError(404, 'Application record not found.');
    }

    const appRow = lockedRows[0];

    if (appRow.status === 'sent' || appRow.status === 'sending') {
      throw new HttpError(409, 'This application is already being sent or has already been sent.');
    }

    const previouslyApproved = appRow.status === 'failed' && appRow.approved_at !== null;
    if (appRow.status !== 'approved' && !previouslyApproved) {
      throw new HttpError(
        400,
        'Review & Send requires explicit approval of this individual email before sending.'
      );
    }

    if (!appRow.email_subject?.trim() || !appRow.email_body?.trim()) {
      throw new HttpError(400, 'Email subject and body cannot be empty.');
    }
    if (!isValidEmail(appRow.hr_email)) {
      throw new HttpError(400, 'A valid recipient email is required before sending this draft.');
    }

    if (!appRow.resume_id) {
      throw new HttpError(400, 'No PDF resume is attached to this application.');
    }

    if (!appRow.generated_at || !appRow.ai_model) {
      throw new HttpError(400, 'Only successfully generated application drafts can be sent.');
    }

    await ensureNoDuplicateSentApplication(connection, {
      jobId: appRow.job_id,
      companyName: appRow.company_name,
      jobRole: appRow.role_title,
      hrEmail: appRow.hr_email,
      jobUrl: appRow.job_url,
      excludeApplicationId: appRow.id,
    });

    const fileInfo = await getResumeFileInfo(appRow.resume_id);
    const pdfBuffer = await fs.promises.readFile(fileInfo.absolutePath);
    const pdfValidation = validatePdfFile(pdfBuffer, fileInfo.downloadName, 'application/pdf');
    if (!pdfValidation.valid) {
      throw new HttpError(400, pdfValidation.error || 'The attached resume is not a valid PDF.');
    }

    await connection.query(
      `UPDATE applications SET status = 'sending', error_message = NULL WHERE id = ?`,
      [id]
    );
    await connection.commit();
    sendDetails = {
      toEmail: appRow.hr_email,
      toName: appRow.hr_name,
      subject: appRow.email_subject,
      body: appRow.email_body,
      attachment: {
        filename: fileInfo.downloadName,
        content: pdfBuffer,
      },
    };
  } catch (err) {
    await connection.rollback().catch(() => undefined);
    throw err;
  } finally {
    connection.release();
  }

  let sendResult: Awaited<ReturnType<typeof sendEmailViaGmail>>;
  try {
    sendResult = await sendEmail(sendDetails);
  } catch (sendErr) {
    const message = sendErr instanceof Error ? sendErr.message : 'Failed to send via Gmail.';
    await pool.query(
      `UPDATE applications SET status = 'failed', error_message = ? WHERE id = ? AND status = 'sending'`,
      [message, id]
    );
    throw sendErr;
  }

  const [updateResult] = await pool.query<ResultSetHeader>(
    `UPDATE applications
     SET status = 'sent', sent_at = NOW(), gmail_message_id = ?, gmail_thread_id = ?,
         sent_to_email = ?, error_message = NULL
     WHERE id = ? AND status = 'sending'`,
    [sendResult.messageId, sendResult.threadId, sendDetails.toEmail, id]
  );
  if (updateResult.affectedRows !== 1) {
    throw new HttpError(
      500,
      'Gmail accepted the email, but its sent status could not be recorded. Verify Gmail before retrying.'
    );
  }

  const updated = await getApplicationRowById(pool, id);
  return toApplicationRecord(updated);
}

export interface BatchApplicationActionResult {
  id: number;
  success: boolean;
  error?: string;
}

async function runApplicationBatch(
  ids: number[],
  action: (id: number) => Promise<unknown>
): Promise<BatchApplicationActionResult[]> {
  const results: BatchApplicationActionResult[] = [];
  for (const id of [...new Set(ids)]) {
    try {
      await action(id);
      results.push({ id, success: true });
    } catch (err) {
      results.push({
        id,
        success: false,
        error: err instanceof Error ? err.message : 'Application action failed.',
      });
    }
  }
  return results;
}

export async function approveApplicationDrafts(
  ids: number[]
): Promise<BatchApplicationActionResult[]> {
  return runApplicationBatch(ids, async (id) => {
    const existing = await getApplicationRowById(pool, id);
    if (existing.status !== 'pending_review') {
      throw new HttpError(400, 'Only pending review drafts can be bulk approved.');
    }
    await approveApplicationDraft(id);
  });
}

export async function sendApprovedApplications(
  ids: number[],
  sendEmail: typeof sendEmailViaGmail = sendEmailViaGmail
): Promise<BatchApplicationActionResult[]> {
  return runApplicationBatch(ids, async (id) => {
    const existing = await getApplicationRowById(pool, id);
    if (existing.status !== 'approved') {
      throw new HttpError(400, 'Only individually approved drafts can be bulk sent.');
    }
    await sendApprovedApplication(id, sendEmail);
  });
}

export async function deleteApplicationDraft(id: number): Promise<void> {
  const existing = await getApplicationRowById(pool, id);
  if (existing.status === 'sent' || existing.status === 'sending') {
    throw new HttpError(
      400,
      'Sending or sent applications cannot be deleted in order to preserve history and duplicate-send protection.'
    );
  }

  const [deleteResult] = await pool.query<ResultSetHeader>(
    `DELETE FROM applications WHERE id = ? AND status NOT IN ('sending', 'sent')`,
    [id]
  );
  if (deleteResult.affectedRows !== 1) {
    throw new HttpError(409, 'This application is being sent or has already been sent.');
  }
}
