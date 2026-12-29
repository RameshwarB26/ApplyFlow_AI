import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../config/db';
import { ResumeProfile, ResumeRecord } from '../types';
import { HttpError } from '../utils/httpError';
import { sanitizeOriginalFilename, validatePdfFile } from '../utils/validation';
import { analyzeResumeWithGemini, extractPdfTextLocally } from './gemini.service';

const RESUME_STORAGE_DIR = path.resolve(__dirname, '../../storage/resumes');
const SAFE_STORED_FILENAME_REGEX = /^[0-9a-f-]{36}\.pdf$/i;

interface ResumeRow extends RowDataPacket {
  id: number;
  filename: string;
  stored_filename: string | null;
  file_path: string;
  file_size: number;
  mime_type: string;
  file_sha256: string | null;
  extracted_text: string | null;
  profile_json: unknown;
  profile_model: string | null;
  profile_analyzed_at: Date | null;
  is_active: number;
  created_at: Date;
  updated_at: Date;
}

function parseProfileJson(raw: unknown): ResumeProfile | null {
  if (!raw) return null;
  if (typeof raw === 'object') return raw as ResumeProfile;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as ResumeProfile;
    } catch {
      return null;
    }
  }
  return null;
}

function toResumeRecord(row: ResumeRow): ResumeRecord {
  const profile = parseProfileJson(row.profile_json);
  return {
    id: row.id,
    filename: row.filename,
    fileSize: Number(row.file_size),
    mimeType: row.mime_type || 'application/pdf',
    isDefault: Boolean(row.is_active),
    profileAnalyzed: Boolean(profile),
    profileModel: row.profile_model ?? null,
    profileAnalyzedAt: row.profile_analyzed_at ? row.profile_analyzed_at.toISOString() : null,
    profile,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function resolveSafeResumePath(storedFilename: string | null): string {
  if (!storedFilename || !SAFE_STORED_FILENAME_REGEX.test(storedFilename)) {
    throw new HttpError(404, 'Resume file reference is invalid or unavailable.');
  }

  const resolved = path.resolve(RESUME_STORAGE_DIR, storedFilename);
  if (!resolved.startsWith(RESUME_STORAGE_DIR + path.sep)) {
    throw new HttpError(403, 'Unsafe file access denied.');
  }

  return resolved;
}

export async function listResumes(): Promise<ResumeRecord[]> {
  const [rows] = await pool.query<ResumeRow[]>(`
    SELECT id, filename, stored_filename, file_path, file_size, mime_type, file_sha256,
           profile_json, profile_model, profile_analyzed_at, is_active, created_at, updated_at
    FROM resumes
    ORDER BY is_active DESC, created_at DESC
  `);

  return rows.map(toResumeRecord);
}

export async function getResumeById(id: number): Promise<ResumeRecord> {
  const [rows] = await pool.query<ResumeRow[]>(
    `SELECT id, filename, stored_filename, file_path, file_size, mime_type, file_sha256,
            profile_json, profile_model, profile_analyzed_at, is_active, created_at, updated_at
     FROM resumes WHERE id = ?`,
    [id]
  );

  if (rows.length === 0) {
    throw new HttpError(404, 'Resume not found.');
  }

  return toResumeRecord(rows[0]);
}

export async function getDefaultResume(): Promise<ResumeRecord | null> {
  const [rows] = await pool.query<ResumeRow[]>(
    `SELECT id, filename, stored_filename, file_path, file_size, mime_type, file_sha256,
            profile_json, profile_model, profile_analyzed_at, is_active, created_at, updated_at
     FROM resumes
     WHERE is_active = 1
     ORDER BY updated_at DESC
     LIMIT 1`
  );

  return rows.length > 0 ? toResumeRecord(rows[0]) : null;
}

export async function uploadResume(
  file: Express.Multer.File | undefined,
  setAsDefaultRequested: boolean
): Promise<ResumeRecord> {
  if (!file) {
    throw new HttpError(400, 'Please select a PDF resume file to upload.');
  }

  const validation = validatePdfFile(file.buffer, file.originalname, file.mimetype);
  if (!validation.valid) {
    throw new HttpError(400, validation.error || 'Invalid PDF file.');
  }

  await fs.promises.mkdir(RESUME_STORAGE_DIR, { recursive: true });

  const storedFilename = `${crypto.randomUUID()}.pdf`;
  const targetPath = resolveSafeResumePath(storedFilename);
  const safeOriginalName = sanitizeOriginalFilename(file.originalname);
  const fileSha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');

  await fs.promises.writeFile(targetPath, file.buffer, { flag: 'wx' });

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [existingCountRows] = await connection.query<RowDataPacket[]>(
      'SELECT COUNT(*) AS cnt FROM resumes'
    );
    const hasExisting = Number(existingCountRows[0]?.cnt ?? 0) > 0;
    const shouldBeActive = !hasExisting || setAsDefaultRequested;

    if (shouldBeActive) {
      await connection.query('UPDATE resumes SET is_active = 0 WHERE is_active = 1');
    }

    const [insertResult] = await connection.query<ResultSetHeader>(
      `INSERT INTO resumes (filename, stored_filename, file_path, file_size, mime_type, file_sha256, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        safeOriginalName,
        storedFilename,
        storedFilename,
        file.buffer.length,
        'application/pdf',
        fileSha256,
        shouldBeActive ? 1 : 0,
      ]
    );

    const [insertedRows] = await connection.query<ResumeRow[]>(
      `SELECT id, filename, stored_filename, file_path, file_size, mime_type, file_sha256,
              profile_json, profile_model, profile_analyzed_at, is_active, created_at, updated_at
       FROM resumes WHERE id = ?`,
      [insertResult.insertId]
    );

    await connection.commit();
    return toResumeRecord(insertedRows[0]);
  } catch (err) {
    await connection.rollback();
    await fs.promises.unlink(targetPath).catch(() => undefined);
    throw err;
  } finally {
    connection.release();
  }
}

export async function analyzeAndCacheResume(
  id: number,
  forceRefresh = false
): Promise<{ resume: ResumeRecord; profile: ResumeProfile; cached: boolean }> {
  const [rows] = await pool.query<ResumeRow[]>(
    `SELECT id, filename, stored_filename, file_path, file_size, mime_type, file_sha256,
            extracted_text, profile_json, profile_model, profile_analyzed_at, is_active, created_at, updated_at
     FROM resumes WHERE id = ?`,
    [id]
  );

  if (rows.length === 0) {
    throw new HttpError(404, 'Resume not found.');
  }

  const row = rows[0];
  const absolutePath = resolveSafeResumePath(row.stored_filename);

  let pdfBuffer: Buffer;
  try {
    pdfBuffer = await fs.promises.readFile(absolutePath);
  } catch {
    throw new HttpError(404, 'Resume PDF file could not be read from server storage.');
  }

  const currentSha256 = crypto.createHash('sha256').update(pdfBuffer).digest('hex');
  const cachedProfile = parseProfileJson(row.profile_json);

  // Return cached profile if file has not changed and refresh was not explicitly requested
  if (!forceRefresh && cachedProfile && row.file_sha256 === currentSha256) {
    return {
      resume: toResumeRecord(row),
      profile: cachedProfile,
      cached: true,
    };
  }

  // Also check if another uploaded resume with the identical SHA-256 was already analyzed
  if (!forceRefresh) {
    const [matchingCache] = await pool.query<ResumeRow[]>(
      `SELECT extracted_text, profile_json, profile_model
       FROM resumes
       WHERE file_sha256 = ? AND profile_json IS NOT NULL
       LIMIT 1`,
      [currentSha256]
    );
    const matchedProfile =
      matchingCache.length > 0 ? parseProfileJson(matchingCache[0].profile_json) : null;

    if (matchedProfile) {
      await pool.query(
        `UPDATE resumes
         SET file_sha256 = ?, extracted_text = ?, profile_json = ?, profile_model = ?, profile_analyzed_at = NOW()
         WHERE id = ?`,
        [
          currentSha256,
          matchingCache[0].extracted_text,
          JSON.stringify(matchedProfile),
          matchingCache[0].profile_model,
          id,
        ]
      );
      const updated = await getResumeById(id);
      return {
        resume: updated,
        profile: matchedProfile,
        cached: true,
      };
    }
  }

  const localText = await extractPdfTextLocally(pdfBuffer);
  const { profile, canonicalText, model } = await analyzeResumeWithGemini(pdfBuffer, localText);

  await pool.query(
    `UPDATE resumes
     SET file_sha256 = ?, extracted_text = ?, profile_json = ?, profile_model = ?, profile_analyzed_at = NOW()
     WHERE id = ?`,
    [currentSha256, canonicalText, JSON.stringify(profile), model, id]
  );

  const updated = await getResumeById(id);
  return {
    resume: updated,
    profile,
    cached: false,
  };
}

export async function setDefaultResume(id: number): Promise<ResumeRecord> {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [existing] = await connection.query<ResumeRow[]>(
      'SELECT id FROM resumes WHERE id = ?',
      [id]
    );
    if (existing.length === 0) {
      throw new HttpError(404, 'Resume not found.');
    }

    await connection.query('UPDATE resumes SET is_active = 0');
    await connection.query('UPDATE resumes SET is_active = 1 WHERE id = ?', [id]);

    const [updated] = await connection.query<ResumeRow[]>(
      `SELECT id, filename, stored_filename, file_path, file_size, mime_type, file_sha256,
              profile_json, profile_model, profile_analyzed_at, is_active, created_at, updated_at
       FROM resumes WHERE id = ?`,
      [id]
    );

    await connection.commit();
    return toResumeRecord(updated[0]);
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
}

export async function getResumeFileInfo(id: number): Promise<{
  absolutePath: string;
  downloadName: string;
  fileSize: number;
}> {
  const [rows] = await pool.query<ResumeRow[]>(
    'SELECT id, filename, stored_filename, file_size FROM resumes WHERE id = ?',
    [id]
  );

  if (rows.length === 0) {
    throw new HttpError(404, 'Resume not found.');
  }

  const row = rows[0];
  const absolutePath = resolveSafeResumePath(row.stored_filename);

  try {
    await fs.promises.access(absolutePath, fs.constants.R_OK);
  } catch {
    throw new HttpError(404, 'Resume file could not be found on server storage.');
  }

  return {
    absolutePath,
    downloadName: sanitizeOriginalFilename(row.filename),
    fileSize: Number(row.file_size),
  };
}

export async function deleteResume(id: number): Promise<void> {
  const connection = await pool.getConnection();
  let fileToDelete: string | null = null;

  try {
    await connection.beginTransaction();

    const [rows] = await connection.query<ResumeRow[]>(
      'SELECT id, stored_filename, is_active FROM resumes WHERE id = ?',
      [id]
    );

    if (rows.length === 0) {
      throw new HttpError(404, 'Resume not found.');
    }

    const target = rows[0];
    if (target.stored_filename && SAFE_STORED_FILENAME_REGEX.test(target.stored_filename)) {
      fileToDelete = resolveSafeResumePath(target.stored_filename);
    }

    await connection.query('DELETE FROM resumes WHERE id = ?', [id]);

    if (target.is_active) {
      const [remaining] = await connection.query<ResumeRow[]>(
        'SELECT id FROM resumes ORDER BY created_at DESC LIMIT 1'
      );
      if (remaining.length > 0) {
        await connection.query('UPDATE resumes SET is_active = 1 WHERE id = ?', [remaining[0].id]);
      }
    }

    await connection.commit();
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }

  if (fileToDelete) {
    await fs.promises.unlink(fileToDelete).catch(() => undefined);
  }
}
