import { RowDataPacket } from 'mysql2';
import { checkDatabaseConnection, pool } from '../config/db';
import {
  ApplicationStatus,
  DashboardOverview,
  DashboardStats,
  RecentApplication,
  RecentJobSummary,
} from '../types';

interface CountRow extends RowDataPacket {
  total_jobs: number;
  pending_review: number;
  approved: number;
  sending: number;
  sent: number;
  failed: number;
}

interface ResumeCountRow extends RowDataPacket {
  active_resumes: number;
}

interface RecentApplicationRow extends RowDataPacket {
  id: number;
  company_name: string;
  role_title: string;
  hr_email: string;
  status: ApplicationStatus;
  source: 'manual' | 'bulk';
  created_at: Date;
  sent_at: Date | null;
}

interface RecentJobRow extends RowDataPacket {
  id: number;
  company_name: string;
  role_title: string;
  hr_email: string;
  location: string | null;
  source: 'manual' | 'bulk';
  application_status: ApplicationStatus | null;
  created_at: Date;
}

const EMPTY_STATS: DashboardStats = {
  totalJobs: 0,
  pendingReview: 0,
  approved: 0,
  sending: 0,
  sent: 0,
  failed: 0,
  activeResumes: 0,
};

export async function getDashboardOverview(): Promise<DashboardOverview> {
  const dbStatus = await checkDatabaseConnection();

  if (!dbStatus.connected) {
    return {
      stats: { ...EMPTY_STATS },
      recentApplications: [],
      recentJobs: [],
      database: {
        connected: false,
        databaseName: dbStatus.database,
        error: dbStatus.error,
      },
    };
  }

  try {
    const [appCounts] = await pool.query<CountRow[]>(`
      SELECT
        (SELECT COUNT(*) FROM jobs) AS total_jobs,
        COALESCE(SUM(CASE WHEN status = 'pending_review' THEN 1 ELSE 0 END), 0) AS pending_review,
        COALESCE(SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END), 0) AS approved,
        COALESCE(SUM(CASE WHEN status = 'sending' THEN 1 ELSE 0 END), 0) AS sending,
        COALESCE(SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END), 0) AS sent,
        COALESCE(SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END), 0) AS failed
      FROM applications
    `);

    const [resumeCounts] = await pool.query<ResumeCountRow[]>(`
      SELECT COUNT(*) AS active_resumes FROM resumes WHERE is_active = 1
    `);

    const [recentAppRows] = await pool.query<RecentApplicationRow[]>(`
      SELECT
        a.id,
        j.company_name,
        j.role_title,
        j.hr_email,
        a.status,
        j.source,
        a.created_at,
        a.sent_at
      FROM applications a
      INNER JOIN jobs j ON j.id = a.job_id
      ORDER BY a.created_at DESC
      LIMIT 10
    `);

    const [recentJobRows] = await pool.query<RecentJobRow[]>(`
      SELECT
        j.id,
        j.company_name,
        j.role_title,
        j.hr_email,
        j.location,
        j.source,
        (SELECT a.status FROM applications a WHERE a.job_id = j.id ORDER BY a.created_at DESC LIMIT 1) AS application_status,
        j.created_at
      FROM jobs j
      ORDER BY j.created_at DESC, j.id DESC
      LIMIT 10
    `);

    const counts = appCounts[0];

    const recentApplications: RecentApplication[] = recentAppRows.map((row) => ({
      id: row.id,
      companyName: row.company_name,
      roleTitle: row.role_title,
      hrEmail: row.hr_email,
      status: row.status,
      source: row.source,
      createdAt: row.created_at.toISOString(),
      sentAt: row.sent_at ? row.sent_at.toISOString() : null,
    }));

    const recentJobs: RecentJobSummary[] = recentJobRows.map((row) => ({
      id: row.id,
      companyName: row.company_name,
      jobRole: row.role_title,
      hrEmail: row.hr_email,
      location: row.location ?? null,
      source: row.source,
      applicationStatus: row.application_status ?? null,
      createdAt: row.created_at.toISOString(),
    }));

    return {
      stats: {
        totalJobs: Number(counts?.total_jobs ?? 0),
        pendingReview: Number(counts?.pending_review ?? 0),
        approved: Number(counts?.approved ?? 0),
        sending: Number(counts?.sending ?? 0),
        sent: Number(counts?.sent ?? 0),
        failed: Number(counts?.failed ?? 0),
        activeResumes: Number(resumeCounts[0]?.active_resumes ?? 0),
      },
      recentApplications,
      recentJobs,
      database: {
        connected: true,
        databaseName: dbStatus.database,
      },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to query dashboard data';
    return {
      stats: { ...EMPTY_STATS },
      recentApplications: [],
      recentJobs: [],
      database: {
        connected: false,
        databaseName: dbStatus.database,
        error: message,
      },
    };
  }
}
