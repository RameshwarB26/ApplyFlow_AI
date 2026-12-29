'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Briefcase,
  CheckCircle2,
  Clock,
  Database,
  FileSpreadsheet,
  FileText,
  LoaderCircle,
  PlusCircle,
  RefreshCw,
  Send,
  XCircle,
  AlertTriangle,
} from 'lucide-react';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatCard } from '@/components/dashboard/StatCard';
import { RecentApplicationsTable } from '@/components/dashboard/RecentApplicationsTable';
import { getDashboardOverview } from '@/lib/api';
import { DashboardOverview } from '@/types';

const INITIAL_OVERVIEW: DashboardOverview = {
  stats: {
    totalJobs: 0,
    pendingReview: 0,
    approved: 0,
    sending: 0,
    sent: 0,
    failed: 0,
    activeResumes: 0,
  },
  recentApplications: [],
  recentJobs: [],
  database: {
    connected: false,
    databaseName: 'job_automation_db',
  },
};

export default function DashboardPage() {
  const [overview, setOverview] = useState<DashboardOverview>(INITIAL_OVERVIEW);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);

  const loadDashboard = async () => {
    setLoading(true);
    setApiError(null);
    try {
      const data = await getDashboardOverview();
      setOverview(data);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to reach backend API server';
      setApiError(message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDashboard();
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description="Monitor job opportunities, active resumes, email approval status, and recent activity."
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadDashboard()}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <Link
              href="/review-queue"
              className="inline-flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3.5 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-100"
            >
              Review Queue ({
                overview.stats.pendingReview + overview.stats.approved + overview.stats.sending
              })
            </Link>
            <Link
              href="/bulk-import"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Bulk Import
            </Link>
            <Link
              href="/add-job"
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700"
            >
              <PlusCircle className="h-4 w-4" />
              Add Job
            </Link>
          </>
        }
      />

      {/* Backend / Database Connectivity Banner */}
      {apiError ? (
        <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <div>
            <p className="font-medium">Backend API unreachable</p>
            <p className="mt-0.5 text-rose-700">
              {apiError}. Start the backend server on port 5000 to view live database metrics.
            </p>
          </div>
        </div>
      ) : !loading && !overview.database.connected ? (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <Database className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <p className="font-medium">
              MySQL database not connected ({overview.database.databaseName})
            </p>
            <p className="mt-0.5 text-amber-800">
              {overview.database.error ||
                'Update backend/.env with your MySQL credentials and run "npm run db:init" inside backend/.'}
            </p>
          </div>
        </div>
      ) : !loading ? (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-sm text-emerald-900">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-emerald-600" />
            <span>
              Connected to MySQL database{' '}
              <span className="font-semibold">{overview.database.databaseName}</span>
            </span>
          </div>
          <Link
            href="/resumes"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 hover:underline"
          >
            <FileText className="h-3.5 w-3.5" />
            Manage Resumes
          </Link>
        </div>
      ) : null}

      {/* Application Statistics */}
      <section
        aria-label="Application statistics"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-7"
      >
        <StatCard
          label="Total Jobs Added"
          value={overview.stats.totalJobs}
          helperText="Manual entries and bulk imports"
          icon={Briefcase}
          accentClassName="bg-indigo-50 text-indigo-600"
        />
        <StatCard
          label="Pending Review"
          value={overview.stats.pendingReview}
          helperText="Waiting for your approval"
          icon={Clock}
          accentClassName="bg-amber-50 text-amber-600"
        />
        <StatCard
          label="Approved Drafts"
          value={overview.stats.approved}
          helperText="Ready for Gmail delivery"
          icon={CheckCircle2}
          accentClassName="bg-blue-50 text-blue-600"
        />
        <StatCard
          label="Sending"
          value={overview.stats.sending}
          helperText="Gmail delivery in progress"
          icon={LoaderCircle}
          accentClassName="bg-cyan-50 text-cyan-600"
        />
        <StatCard
          label="Emails Sent"
          value={overview.stats.sent}
          helperText="Sent with resume attached"
          icon={Send}
          accentClassName="bg-emerald-50 text-emerald-600"
        />
        <StatCard
          label="Failed"
          value={overview.stats.failed}
          helperText="Needs attention or retry"
          icon={XCircle}
          accentClassName="bg-rose-50 text-rose-600"
        />
        <StatCard
          label="Active Resumes"
          value={overview.stats.activeResumes}
          helperText="Default PDF resume ready"
          icon={FileText}
          accentClassName="bg-violet-50 text-violet-600"
        />
      </section>

      {/* Recent Jobs & Applications */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Recent Jobs &amp; Applications</h2>
            <p className="text-sm text-slate-600">
              Latest 10 job opportunities and their current application state.
            </p>
          </div>
          <Link
            href="/add-job"
            className="text-sm font-medium text-indigo-600 hover:text-indigo-700"
          >
            Manage all jobs &rarr;
          </Link>
        </div>

        <RecentApplicationsTable jobs={overview.recentJobs} />
      </section>
    </div>
  );
}
