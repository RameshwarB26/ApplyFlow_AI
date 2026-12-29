import { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { pool } from '../config/db';
import { ApplicationStatus, JobInput, JobRecord } from '../types';
import { HttpError } from '../utils/httpError';
import {
  isValidEmail,
  isValidHttpUrl,
  normalizeEmail,
  normalizeText,
  normalizeUrl,
} from '../utils/validation';

export interface JobRow extends RowDataPacket {
  id: number;
  company_name: string;
  hr_name: string | null;
  hr_email: string;
  role_title: string;
  job_description: string;
  job_url: string | null;
  location: string | null;
  notes: string | null;
  source: 'manual' | 'bulk';
  normalized_company: string;
  normalized_role: string;
  normalized_hr_email: string;
  normalized_job_url: string | null;
  application_id?: number | null;
  application_status?: ApplicationStatus | null;
  created_at: Date;
  updated_at: Date;
}

export interface NormalizedJobFields {
  companyName: string;
  hrName: string | null;
  hrEmail: string;
  jobRole: string;
  jobDescription: string;
  jobUrl: string | null;
  location: string | null;
  notes: string | null;
  normalizedCompany: string;
  normalizedRole: string;
  normalizedHrEmail: string;
  normalizedJobUrl: string | null;
}

export interface DuplicateMatch {
  existingJobId: number;
  reason: string;
}

export function toJobRecord(row: JobRow): JobRecord {
  return {
    id: row.id,
    companyName: row.company_name,
    hrName: row.hr_name ?? null,
    hrEmail: row.hr_email,
    jobRole: row.role_title,
    jobDescription: row.job_description,
    jobUrl: row.job_url ?? null,
    location: row.location ?? null,
    notes: row.notes ?? null,
    source: row.source,
    applicationId: row.application_id ?? null,
    applicationStatus: row.application_status ?? null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export function validateJobInput(raw: JobInput): {
  valid: boolean;
  errors: string[];
  sanitized: NormalizedJobFields;
} {
  const companyName = (raw.companyName ?? '').trim();
  const hrName = (raw.hrName ?? '').trim() || null;
  const hrEmail = (raw.hrEmail ?? '').trim();
  const jobRole = (raw.jobRole ?? '').trim();
  const jobDescription = (raw.jobDescription ?? '').trim();
  const jobUrl = (raw.jobUrl ?? '').trim() || null;
  const location = (raw.location ?? '').trim() || null;
  const notes = (raw.notes ?? '').trim() || null;

  const errors: string[] = [];

  if (!companyName) {
    errors.push('Company name is required.');
  } else if (companyName.length > 255) {
    errors.push('Company name must be 255 characters or fewer.');
  }

  if (!hrEmail) {
    errors.push('HR email is required.');
  } else if (!isValidEmail(hrEmail)) {
    errors.push('HR email format is invalid.');
  } else if (hrEmail.length > 320) {
    errors.push('HR email must be 320 characters or fewer.');
  }

  if (!jobRole) {
    errors.push('Job role is required.');
  } else if (jobRole.length > 255) {
    errors.push('Job role must be 255 characters or fewer.');
  }

  if (!jobDescription) {
    errors.push('Job description is required.');
  }

  if (jobUrl && !isValidHttpUrl(jobUrl)) {
    errors.push('Job URL must be a valid http:// or https:// URL.');
  } else if (jobUrl && jobUrl.length > 1000) {
    errors.push('Job URL must be 1000 characters or fewer.');
  }

  if (hrName && hrName.length > 255) {
    errors.push('HR name must be 255 characters or fewer.');
  }
  if (location && location.length > 255) {
    errors.push('Location must be 255 characters or fewer.');
  }

  return {
    valid: errors.length === 0,
    errors,
    sanitized: {
      companyName,
      hrName,
      hrEmail,
      jobRole,
      jobDescription,
      jobUrl,
      location,
      notes,
      normalizedCompany: normalizeText(companyName),
      normalizedRole: normalizeText(jobRole),
      normalizedHrEmail: normalizeEmail(hrEmail),
      normalizedJobUrl: normalizeUrl(jobUrl),
    },
  };
}

export function checkInMemoryDuplicate(
  candidate: NormalizedJobFields,
  existing: NormalizedJobFields
): string | null {
  if (
    candidate.normalizedJobUrl &&
    existing.normalizedJobUrl &&
    candidate.normalizedJobUrl === existing.normalizedJobUrl &&
    candidate.normalizedCompany === existing.normalizedCompany
  ) {
    return 'Duplicate job URL for the same company';
  }

  if (
    candidate.normalizedCompany === existing.normalizedCompany &&
    candidate.normalizedRole === existing.normalizedRole &&
    (candidate.normalizedHrEmail === existing.normalizedHrEmail ||
      (candidate.normalizedJobUrl !== null &&
        existing.normalizedJobUrl !== null &&
        candidate.normalizedJobUrl === existing.normalizedJobUrl))
  ) {
    return 'Duplicate company, job role, and HR contact/URL';
  }

  return null;
}

export async function findDuplicateJobInDb(
  executor: Pool | PoolConnection,
  candidate: NormalizedJobFields,
  excludeJobId?: number
): Promise<DuplicateMatch | null> {
  const params: unknown[] = [candidate.normalizedCompany];
  let urlClause = '';

  if (candidate.normalizedJobUrl) {
    urlClause = 'OR normalized_job_url = ?';
    params.push(candidate.normalizedJobUrl);
  }

  let excludeClause = '';
  if (excludeJobId !== undefined) {
    excludeClause = 'AND id <> ?';
    params.push(excludeJobId);
  }

  const [rows] = await executor.query<JobRow[]>(
    `SELECT id, company_name, role_title, hr_email, job_url,
            normalized_company, normalized_role, normalized_hr_email, normalized_job_url
     FROM jobs
     WHERE (normalized_company = ? ${urlClause}) ${excludeClause}`,
    params
  );

  for (const row of rows) {
    const reason = checkInMemoryDuplicate(candidate, {
      companyName: row.company_name,
      hrName: null,
      hrEmail: row.hr_email,
      jobRole: row.role_title,
      jobDescription: '',
      jobUrl: row.job_url,
      location: null,
      notes: null,
      normalizedCompany: row.normalized_company || normalizeText(row.company_name),
      normalizedRole: row.normalized_role || normalizeText(row.role_title),
      normalizedHrEmail: row.normalized_hr_email || normalizeEmail(row.hr_email),
      normalizedJobUrl: row.normalized_job_url ?? normalizeUrl(row.job_url),
    });

    if (reason) {
      return { existingJobId: row.id, reason };
    }
  }

  return null;
}

export async function insertValidatedJob(
  executor: Pool | PoolConnection,
  sanitized: NormalizedJobFields,
  source: 'manual' | 'bulk'
): Promise<JobRecord> {
  const [result] = await executor.query<ResultSetHeader>(
    `INSERT INTO jobs (
      company_name, hr_name, hr_email, role_title, job_description,
      job_url, location, notes, source,
      normalized_company, normalized_role, normalized_hr_email, normalized_job_url
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      sanitized.companyName,
      sanitized.hrName,
      sanitized.hrEmail,
      sanitized.jobRole,
      sanitized.jobDescription,
      sanitized.jobUrl,
      sanitized.location,
      sanitized.notes,
      source,
      sanitized.normalizedCompany,
      sanitized.normalizedRole,
      sanitized.normalizedHrEmail,
      sanitized.normalizedJobUrl,
    ]
  );

  const [rows] = await executor.query<JobRow[]>(
    `SELECT j.*, NULL AS application_id, NULL AS application_status
     FROM jobs j WHERE j.id = ?`,
    [result.insertId]
  );

  return toJobRecord(rows[0]);
}

export async function listJobs(options: {
  search?: string;
  source?: string;
  page?: number;
  limit?: number;
}): Promise<{
  jobs: JobRecord[];
  total: number;
  page: number;
  limit: number;
}> {
  const search = (options.search ?? '').trim();
  const source = options.source === 'manual' || options.source === 'bulk' ? options.source : undefined;
  const page = Math.max(1, Number(options.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(options.limit) || 25));
  const offset = (page - 1) * limit;

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (search) {
    const likePattern = `%${search}%`;
    conditions.push(
      '(j.company_name LIKE ? OR j.role_title LIKE ? OR j.hr_email LIKE ? OR COALESCE(j.hr_name, "") LIKE ? OR COALESCE(j.location, "") LIKE ?)'
    );
    params.push(likePattern, likePattern, likePattern, likePattern, likePattern);
  }

  if (source) {
    conditions.push('j.source = ?');
    params.push(source);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [countRows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS total FROM jobs j ${whereSql}`,
    params
  );
  const total = Number(countRows[0]?.total ?? 0);

  const [rows] = await pool.query<JobRow[]>(
    `SELECT j.*,
      (SELECT a.id FROM applications a WHERE a.job_id = j.id ORDER BY a.created_at DESC LIMIT 1) AS application_id,
      (SELECT a.status FROM applications a WHERE a.job_id = j.id ORDER BY a.created_at DESC LIMIT 1) AS application_status
     FROM jobs j
     ${whereSql}
     ORDER BY j.created_at DESC, j.id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return {
    jobs: rows.map(toJobRecord),
    total,
    page,
    limit,
  };
}

export async function createManualJob(input: JobInput): Promise<JobRecord> {
  const validation = validateJobInput(input);
  if (!validation.valid) {
    throw new HttpError(400, validation.errors[0], { errors: validation.errors });
  }

  const duplicate = await findDuplicateJobInDb(pool, validation.sanitized);
  if (duplicate) {
    throw new HttpError(409, `${duplicate.reason} (existing job #${duplicate.existingJobId}).`, {
      existingJobId: duplicate.existingJobId,
    });
  }

  return insertValidatedJob(pool, validation.sanitized, 'manual');
}

export async function updateJob(id: number, input: JobInput): Promise<JobRecord> {
  const [existing] = await pool.query<JobRow[]>('SELECT id FROM jobs WHERE id = ?', [id]);
  if (existing.length === 0) {
    throw new HttpError(404, 'Job record not found.');
  }

  const validation = validateJobInput(input);
  if (!validation.valid) {
    throw new HttpError(400, validation.errors[0], { errors: validation.errors });
  }

  const duplicate = await findDuplicateJobInDb(pool, validation.sanitized, id);
  if (duplicate) {
    throw new HttpError(409, `${duplicate.reason} (existing job #${duplicate.existingJobId}).`, {
      existingJobId: duplicate.existingJobId,
    });
  }

  const s = validation.sanitized;
  await pool.query(
    `UPDATE jobs
     SET company_name = ?, hr_name = ?, hr_email = ?, role_title = ?, job_description = ?,
         job_url = ?, location = ?, notes = ?,
         normalized_company = ?, normalized_role = ?, normalized_hr_email = ?, normalized_job_url = ?
     WHERE id = ?`,
    [
      s.companyName,
      s.hrName,
      s.hrEmail,
      s.jobRole,
      s.jobDescription,
      s.jobUrl,
      s.location,
      s.notes,
      s.normalizedCompany,
      s.normalizedRole,
      s.normalizedHrEmail,
      s.normalizedJobUrl,
      id,
    ]
  );

  const [rows] = await pool.query<JobRow[]>(
    `SELECT j.*,
      (SELECT a.id FROM applications a WHERE a.job_id = j.id ORDER BY a.created_at DESC LIMIT 1) AS application_id,
      (SELECT a.status FROM applications a WHERE a.job_id = j.id ORDER BY a.created_at DESC LIMIT 1) AS application_status
     FROM jobs j WHERE j.id = ?`,
    [id]
  );

  return toJobRecord(rows[0]);
}

export async function getJobById(id: number): Promise<JobRecord> {
  const [rows] = await pool.query<JobRow[]>(
    `SELECT j.*,
      (SELECT a.id FROM applications a WHERE a.job_id = j.id ORDER BY a.created_at DESC LIMIT 1) AS application_id,
      (SELECT a.status FROM applications a WHERE a.job_id = j.id ORDER BY a.created_at DESC LIMIT 1) AS application_status
     FROM jobs j WHERE j.id = ?`,
    [id]
  );
  if (rows.length === 0) {
    throw new HttpError(404, 'Job record not found.');
  }
  return toJobRecord(rows[0]);
}

export async function deleteJob(id: number): Promise<void> {
  const [result] = await pool.query<ResultSetHeader>('DELETE FROM jobs WHERE id = ?', [id]);
  if (result.affectedRows === 0) {
    throw new HttpError(404, 'Job record not found.');
  }
}
