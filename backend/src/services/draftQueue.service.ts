import { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { pool } from '../config/db';
import { HttpError } from '../utils/httpError';
import { generateDraftForJob } from './applications.service';

const QUEUE_DELAY_MS = 1200;
const MAX_QUEUE_ATTEMPTS = 6;

export type DraftQueueStatus = 'queued' | 'processing' | 'completed' | 'deferred' | 'failed';

export interface DraftQueueItem {
  id: number;
  jobId: number;
  companyName: string;
  jobRole: string;
  resumeId: number | null;
  preferenceId: number | null;
  status: DraftQueueStatus;
  attempts: number;
  lastError: string | null;
  availableAt: string;
  updatedAt: string;
}

export interface DraftQueueSnapshot {
  counts: Record<DraftQueueStatus, number>;
  active: DraftQueueItem[];
  running: boolean;
}

interface QueueRow extends RowDataPacket {
  id: number;
  job_id: number;
  company_name: string;
  role_title: string;
  resume_id: number | null;
  preference_id: number | null;
  status: DraftQueueStatus;
  attempts: number;
  last_error: string | null;
  available_at: Date;
  updated_at: Date;
}

let pumping = false;
let resumeTimer: NodeJS.Timeout | null = null;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isQuotaError(err: unknown): boolean {
  return err instanceof HttpError && err.statusCode === 429;
}

function toItem(row: QueueRow): DraftQueueItem {
  return {
    id: row.id,
    jobId: row.job_id,
    companyName: row.company_name,
    jobRole: row.role_title,
    resumeId: row.resume_id,
    preferenceId: row.preference_id,
    status: row.status,
    attempts: Number(row.attempts),
    lastError: row.last_error,
    availableAt: row.available_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function getDraftQueueSnapshot(): Promise<DraftQueueSnapshot> {
  const [countRows] = await pool.query<RowDataPacket[]>(
    `SELECT status, COUNT(*) AS cnt FROM draft_generation_queue GROUP BY status`
  );
  const counts: Record<DraftQueueStatus, number> = {
    queued: 0,
    processing: 0,
    completed: 0,
    deferred: 0,
    failed: 0,
  };
  for (const row of countRows) {
    const status = row.status as DraftQueueStatus;
    if (status in counts) counts[status] = Number(row.cnt ?? 0);
  }

  const [rows] = await pool.query<QueueRow[]>(
    `SELECT q.id, q.job_id, j.company_name, j.role_title, q.resume_id, q.preference_id,
            q.status, q.attempts, q.last_error, q.available_at, q.updated_at
     FROM draft_generation_queue q
     INNER JOIN jobs j ON j.id = q.job_id
     WHERE q.status IN ('queued', 'processing', 'deferred', 'failed')
     ORDER BY FIELD(q.status, 'processing', 'queued', 'deferred', 'failed'), q.id ASC
     LIMIT 50`
  );

  return {
    counts,
    active: rows.map(toItem),
    running: pumping,
  };
}

async function resolveUndraftedJobIds(): Promise<number[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT j.id
     FROM jobs j
     LEFT JOIN applications a
       ON a.job_id = j.id AND a.status <> 'rejected'
     WHERE a.id IS NULL
     ORDER BY j.id ASC`
  );
  return rows.map((row) => Number(row.id));
}

export async function enqueueDraftJobs(input: {
  jobIds?: number[];
  allUndrafted?: boolean;
  resumeId?: number | null;
  preferenceId?: number | null;
}): Promise<{ queued: number; jobIds: number[] }> {
  const requested = input.allUndrafted
    ? await resolveUndraftedJobIds()
    : (input.jobIds ?? []).map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0);

  const uniqueIds = [...new Set(requested)];
  if (uniqueIds.length === 0) {
    throw new HttpError(400, 'No jobs were available to queue for draft generation.');
  }

  const [existingJobs] = await pool.query<RowDataPacket[]>(
    `SELECT id FROM jobs WHERE id IN (${uniqueIds.map(() => '?').join(',')})`,
    uniqueIds
  );
  const validIds = existingJobs.map((row) => Number(row.id));
  if (validIds.length === 0) {
    throw new HttpError(404, 'None of the selected jobs were found.');
  }

  for (const jobId of validIds) {
    await pool.query<ResultSetHeader>(
      `INSERT INTO draft_generation_queue (job_id, resume_id, preference_id, status, attempts, last_error, available_at)
       VALUES (?, ?, ?, 'queued', 0, NULL, NOW())
       ON DUPLICATE KEY UPDATE
         resume_id = VALUES(resume_id),
         preference_id = VALUES(preference_id),
         status = IF(status = 'processing', status, 'queued'),
         attempts = IF(status = 'processing', attempts, 0),
         last_error = IF(status = 'processing', last_error, NULL),
         available_at = IF(status = 'processing', available_at, NOW())`,
      [jobId, input.resumeId ?? null, input.preferenceId ?? null]
    );
  }

  void pumpDraftQueue();
  return { queued: validIds.length, jobIds: validIds };
}

async function claimNextJob(): Promise<QueueRow | null> {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query<QueueRow[]>(
      `SELECT q.id, q.job_id, j.company_name, j.role_title, q.resume_id, q.preference_id,
              q.status, q.attempts, q.last_error, q.available_at, q.updated_at
       FROM draft_generation_queue q
       INNER JOIN jobs j ON j.id = q.job_id
       WHERE q.status IN ('queued', 'deferred') AND q.available_at <= NOW()
       ORDER BY q.id ASC
       LIMIT 1
       FOR UPDATE`
    );

    if (rows.length === 0) {
      await connection.commit();
      return null;
    }

    await connection.query(
      `UPDATE draft_generation_queue SET status = 'processing', attempts = attempts + 1 WHERE id = ?`,
      [rows[0].id]
    );
    await connection.commit();
    return rows[0];
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

function scheduleResume(waitMs: number): void {
  if (resumeTimer) clearTimeout(resumeTimer);
  resumeTimer = setTimeout(() => {
    resumeTimer = null;
    void pumpDraftQueue();
  }, waitMs);
}

async function processClaimed(row: QueueRow): Promise<'done' | 'deferred'> {
  try {
    await generateDraftForJob({
      jobId: row.job_id,
      resumeId: row.resume_id,
      preferenceId: row.preference_id,
      regenerate: false,
    });
    await pool.query(
      `UPDATE draft_generation_queue
       SET status = 'completed', last_error = NULL
       WHERE id = ?`,
      [row.id]
    );
    return 'done';
  } catch (err) {
    if (err instanceof HttpError && err.statusCode === 409) {
      await pool.query(
        `UPDATE draft_generation_queue SET status = 'completed', last_error = ? WHERE id = ?`,
        [err.message, row.id]
      );
      return 'done';
    }

    const message = err instanceof Error ? err.message : 'Draft generation failed.';
    const attempts = Number(row.attempts) + 1;

    if (isQuotaError(err) && attempts < MAX_QUEUE_ATTEMPTS) {
      const waitMs = Math.min(60_000, 4000 * 2 ** Math.max(0, attempts - 1));
      await pool.query(
        `UPDATE draft_generation_queue
         SET status = 'deferred', last_error = ?, available_at = DATE_ADD(NOW(), INTERVAL ? SECOND)
         WHERE id = ?`,
        [message, Math.ceil(waitMs / 1000), row.id]
      );
      scheduleResume(waitMs);
      return 'deferred';
    }

    await pool.query(
      `UPDATE draft_generation_queue SET status = 'failed', last_error = ? WHERE id = ?`,
      [message, row.id]
    );
    return 'done';
  }
}

export async function pumpDraftQueue(): Promise<void> {
  if (pumping) return;
  pumping = true;
  try {
    while (true) {
      const next = await claimNextJob();
      if (!next) break;
      const outcome = await processClaimed(next);
      if (outcome === 'deferred') break;
      await sleep(QUEUE_DELAY_MS);
    }
  } catch (err) {
    console.error(
      'Draft queue worker stopped:',
      err instanceof Error ? err.message : err
    );
  } finally {
    pumping = false;
  }
}

export function startDraftQueueWorker(): void {
  void pumpDraftQueue();
}
