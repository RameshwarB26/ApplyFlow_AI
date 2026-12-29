import { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../config/db';
import { JobPreferenceInput, JobPreferenceRecord } from '../types';
import { HttpError } from '../utils/httpError';
import { normalizeStringList, safeJsonParseArray } from '../utils/validation';

interface PreferenceRow extends RowDataPacket {
  id: number;
  title: string;
  target_roles: unknown;
  skills: unknown;
  preferred_locations: unknown;
  experience_level: string | null;
  experience_years: number | null;
  created_at: Date;
  updated_at: Date;
}

const VALID_EXPERIENCE_LEVELS = new Set([
  'Internship',
  'Entry Level',
  'Mid-Level',
  'Senior',
  'Lead / Principal',
]);

function toPreferenceRecord(row: PreferenceRow): JobPreferenceRecord {
  return {
    id: row.id,
    title: row.title || 'Default Preference',
    targetRoles: safeJsonParseArray(row.target_roles),
    skills: safeJsonParseArray(row.skills),
    preferredLocations: safeJsonParseArray(row.preferred_locations),
    experienceLevel: row.experience_level ?? null,
    experienceYears: row.experience_years !== null ? Number(row.experience_years) : null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

function validateAndNormalizePreference(raw: JobPreferenceInput): {
  title: string;
  targetRoles: string[];
  skills: string[];
  preferredLocations: string[];
  experienceLevel: string | null;
  experienceYears: number | null;
} {
  const title = (raw.title ?? '').trim() || 'Job Search Profile';
  if (title.length > 150) {
    throw new HttpError(400, 'Profile title must be 150 characters or fewer.');
  }

  const targetRoles = normalizeStringList(raw.targetRoles);
  const skills = normalizeStringList(raw.skills);
  const preferredLocations = normalizeStringList(raw.preferredLocations ?? []);

  if (targetRoles.length === 0) {
    throw new HttpError(400, 'Please enter at least one target job role.');
  }
  if (skills.length === 0) {
    throw new HttpError(400, 'Please enter at least one technical skill.');
  }

  let experienceLevel: string | null = null;
  if (raw.experienceLevel && raw.experienceLevel.trim()) {
    const trimmedLevel = raw.experienceLevel.trim();
    if (!VALID_EXPERIENCE_LEVELS.has(trimmedLevel)) {
      throw new HttpError(400, 'Invalid experience level selected.');
    }
    experienceLevel = trimmedLevel;
  }

  let experienceYears: number | null = null;
  if (raw.experienceYears !== undefined && raw.experienceYears !== null && String(raw.experienceYears) !== '') {
    const parsed = Number(raw.experienceYears);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 60) {
      throw new HttpError(400, 'Years of experience must be a whole number between 0 and 60.');
    }
    experienceYears = parsed;
  }

  return {
    title,
    targetRoles,
    skills,
    preferredLocations,
    experienceLevel,
    experienceYears,
  };
}

export async function listPreferences(): Promise<JobPreferenceRecord[]> {
  const [rows] = await pool.query<PreferenceRow[]>(`
    SELECT id, title, target_roles, skills, preferred_locations, experience_level, experience_years, created_at, updated_at
    FROM job_preferences
    ORDER BY updated_at DESC, id DESC
  `);

  return rows.map(toPreferenceRecord);
}

export async function createPreference(input: JobPreferenceInput): Promise<JobPreferenceRecord> {
  const normalized = validateAndNormalizePreference(input);

  const [result] = await pool.query<ResultSetHeader>(
    `INSERT INTO job_preferences (title, target_roles, skills, preferred_locations, experience_level, experience_years)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      normalized.title,
      JSON.stringify(normalized.targetRoles),
      JSON.stringify(normalized.skills),
      JSON.stringify(normalized.preferredLocations),
      normalized.experienceLevel,
      normalized.experienceYears,
    ]
  );

  const [rows] = await pool.query<PreferenceRow[]>(
    `SELECT id, title, target_roles, skills, preferred_locations, experience_level, experience_years, created_at, updated_at
     FROM job_preferences WHERE id = ?`,
    [result.insertId]
  );

  return toPreferenceRecord(rows[0]);
}

export async function updatePreference(
  id: number,
  input: JobPreferenceInput
): Promise<JobPreferenceRecord> {
  const normalized = validateAndNormalizePreference(input);

  const [existing] = await pool.query<PreferenceRow[]>(
    'SELECT id FROM job_preferences WHERE id = ?',
    [id]
  );
  if (existing.length === 0) {
    throw new HttpError(404, 'Job preference profile not found.');
  }

  await pool.query(
    `UPDATE job_preferences
     SET title = ?, target_roles = ?, skills = ?, preferred_locations = ?, experience_level = ?, experience_years = ?
     WHERE id = ?`,
    [
      normalized.title,
      JSON.stringify(normalized.targetRoles),
      JSON.stringify(normalized.skills),
      JSON.stringify(normalized.preferredLocations),
      normalized.experienceLevel,
      normalized.experienceYears,
      id,
    ]
  );

  const [rows] = await pool.query<PreferenceRow[]>(
    `SELECT id, title, target_roles, skills, preferred_locations, experience_level, experience_years, created_at, updated_at
     FROM job_preferences WHERE id = ?`,
    [id]
  );

  return toPreferenceRecord(rows[0]);
}

export async function deletePreference(id: number): Promise<void> {
  const [result] = await pool.query<ResultSetHeader>(
    'DELETE FROM job_preferences WHERE id = ?',
    [id]
  );
  if (result.affectedRows === 0) {
    throw new HttpError(404, 'Job preference profile not found.');
  }
}
