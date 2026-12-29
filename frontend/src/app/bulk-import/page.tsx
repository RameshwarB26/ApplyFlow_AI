'use client';

import { DragEvent, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  CopyX,
  Download,
  FileSpreadsheet,
  Search,
  UploadCloud,
} from 'lucide-react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { PageHeader } from '@/components/ui/PageHeader';
import { executeBulkImport, getBulkTemplateUrl, previewBulkImport } from '@/lib/api';
import { BulkImportExecuteResponse, BulkImportPreviewResponse } from '@/types';

const EXPECTED_COLUMNS = [
  'company_name',
  'hr_name',
  'hr_email',
  'job_role',
  'job_description',
  'job_url',
  'location',
  'notes',
];

export default function BulkImportPage() {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [preview, setPreview] = useState<BulkImportPreviewResponse | null>(null);
  const [importResult, setImportResult] = useState<BulkImportExecuteResponse | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'valid' | 'duplicate' | 'error'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [alert, setAlert] = useState<{ variant: 'success' | 'error' | 'info'; message: string } | null>(
    null
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileSelection = async (file: File | undefined) => {
    if (!file) return;

    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.csv') && !lower.endsWith('.xlsx')) {
      setAlert({ variant: 'error', message: 'Please upload a .csv or .xlsx file.' });
      return;
    }

    setSelectedFile(file);
    setImportResult(null);
    setPreview(null);
    setStatusFilter('all');
    setSearchQuery('');
    setAlert(null);
    setPreviewing(true);

    try {
      const result = await previewBulkImport(file);
      setPreview(result);
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to parse spreadsheet.',
      });
    } finally {
      setPreviewing(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files?.[0];
    void handleFileSelection(file);
  };

  const handleConfirmImport = async () => {
    if (!selectedFile) return;

    setImporting(true);
    setAlert(null);
    try {
      const result = await executeBulkImport(selectedFile);
      setImportResult(result);
      setPreview(null);
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }

      setAlert({
        variant: result.summary.importedCount > 0 ? 'success' : 'info',
        message: `Import completed: ${result.summary.importedCount} imported, ${result.summary.duplicateCount} duplicate(s) skipped, ${result.summary.failedCount} failed validation.`,
      });
    } catch (err) {
      setAlert({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Bulk import failed.',
      });
    } finally {
      setImporting(false);
    }
  };

  const filteredPreviewRows = useMemo(() => {
    if (!preview) return [];
    const q = searchQuery.trim().toLowerCase();
    return preview.rows.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (!q) return true;
      return (
        row.data.companyName.toLowerCase().includes(q) ||
        row.data.jobRole.toLowerCase().includes(q) ||
        row.data.hrEmail.toLowerCase().includes(q)
      );
    });
  }, [preview, statusFilter, searchQuery]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bulk Job Import"
        description="Upload CSV or Excel (.xlsx) files, preview validation and duplicates, and import valid job rows."
        actions={
          <a
            href={getBulkTemplateUrl()}
            download="job_import_template.csv"
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" />
            Download Sample CSV
          </a>
        }
      />

      {alert ? (
        <AlertBanner
          variant={alert.variant}
          message={alert.message}
          onDismiss={() => setAlert(null)}
        />
      ) : null}

      {/* Upload Dropzone */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
          className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors ${
            dragActive ? 'border-indigo-500 bg-indigo-50/70' : 'border-slate-300 bg-slate-50/70'
          }`}
        >
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-indigo-50 text-indigo-600">
            <UploadCloud className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-sm font-semibold text-slate-900">
            Upload a CSV or Excel (.xlsx) file
          </h2>
          <p className="mt-1.5 max-w-2xl text-xs text-slate-600">
            Expected columns:{' '}
            {EXPECTED_COLUMNS.map((col, idx) => (
              <span key={col}>
                <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[11px] text-slate-800">
                  {col}
                </code>
                {idx < EXPECTED_COLUMNS.length - 1 ? ', ' : ''}
              </span>
            ))}
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(e) => void handleFileSelection(e.target.files?.[0])}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={previewing || importing}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
          >
            <FileSpreadsheet className="h-4 w-4" />
            {previewing ? 'Parsing Spreadsheet...' : 'Choose CSV / XLSX File'}
          </button>
        </div>
      </div>

      {/* Preview Section */}
      {preview ? (
        <div className="space-y-4">
          {/* Summary Counts */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs font-medium text-slate-500">Total Parsed Rows</p>
              <p className="mt-1 text-2xl font-semibold text-slate-900">
                {preview.summary.totalRows}
              </p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-sm">
              <p className="text-xs font-medium text-emerald-700">Ready to Import</p>
              <p className="mt-1 text-2xl font-semibold text-emerald-800">
                {preview.summary.validCount}
              </p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 shadow-sm">
              <p className="text-xs font-medium text-amber-700">Duplicates Detected</p>
              <p className="mt-1 text-2xl font-semibold text-amber-800">
                {preview.summary.duplicateCount}
              </p>
            </div>
            <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4 shadow-sm">
              <p className="text-xs font-medium text-rose-700">Validation Errors</p>
              <p className="mt-1 text-2xl font-semibold text-rose-800">
                {preview.summary.errorCount}
              </p>
            </div>
          </div>

          {/* Preview Controls */}
          <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: 'all', label: `All (${preview.summary.totalRows})` },
                  { id: 'valid', label: `Valid (${preview.summary.validCount})` },
                  { id: 'duplicate', label: `Duplicates (${preview.summary.duplicateCount})` },
                  { id: 'error', label: `Errors (${preview.summary.errorCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    statusFilter === tab.id
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <div className="relative w-full sm:w-56">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter preview rows..."
                  className="w-full rounded-lg border border-slate-300 py-1.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <button
                type="button"
                onClick={() => void handleConfirmImport()}
                disabled={importing || preview.summary.validCount === 0}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                {importing
                  ? 'Importing...'
                  : `Import ${preview.summary.validCount} Valid Record${preview.summary.validCount === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>

          {/* Preview Table */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Row</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Company</th>
                    <th className="px-4 py-3">Job Role</th>
                    <th className="px-4 py-3">HR Email</th>
                    <th className="px-4 py-3">Location</th>
                    <th className="px-4 py-3">Details / Issues</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {filteredPreviewRows.map((row) => (
                    <tr key={row.rowNumber} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-500">
                        #{row.rowNumber}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        {row.status === 'valid' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" />
                            Valid
                          </span>
                        ) : row.status === 'duplicate' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700">
                            <CopyX className="h-3 w-3" />
                            Duplicate
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-medium text-rose-700">
                            <AlertCircle className="h-3 w-3" />
                            Error
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900">
                        {row.data.companyName || <span className="text-slate-400">Missing</span>}
                      </td>
                      <td className="px-4 py-3 text-slate-700">
                        {row.data.jobRole || <span className="text-slate-400">Missing</span>}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {row.data.hrEmail || <span className="text-slate-400">Missing</span>}
                      </td>
                      <td className="px-4 py-3 text-slate-500">{row.data.location || '—'}</td>
                      <td className="px-4 py-3 text-xs">
                        {row.status === 'valid' ? (
                          <span className="text-emerald-700">Ready for import</span>
                        ) : row.status === 'duplicate' ? (
                          <span className="text-amber-800">{row.duplicateReason}</span>
                        ) : (
                          <ul className="list-disc pl-4 text-rose-700">
                            {row.errors.map((err, i) => (
                              <li key={i}>{err}</li>
                            ))}
                          </ul>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {/* Post-Import Summary */}
      {importResult ? (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Import Summary</h2>
              <p className="text-xs text-slate-600">
                Processed {importResult.summary.totalRows} row(s) from your spreadsheet.
              </p>
            </div>
            <Link
              href="/add-job"
              className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-700"
            >
              View Saved Jobs &rarr;
            </Link>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-4">
              <p className="text-xs font-medium text-emerald-700">Imported</p>
              <p className="mt-1 text-2xl font-semibold text-emerald-900">
                {importResult.summary.importedCount}
              </p>
            </div>
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-4">
              <p className="text-xs font-medium text-amber-700">Duplicates Skipped</p>
              <p className="mt-1 text-2xl font-semibold text-amber-900">
                {importResult.summary.duplicateCount}
              </p>
            </div>
            <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-4">
              <p className="text-xs font-medium text-rose-700">Failed Validation</p>
              <p className="mt-1 text-2xl font-semibold text-rose-900">
                {importResult.summary.failedCount}
              </p>
            </div>
          </div>

          {importResult.errors.length > 0 ? (
            <div>
              <h3 className="text-sm font-semibold text-rose-800">Row Validation Errors</h3>
              <ul className="mt-2 space-y-1.5 text-xs text-rose-700">
                {importResult.errors.map((errRow) => (
                  <li key={errRow.rowNumber} className="rounded-lg bg-rose-50 px-3 py-2">
                    <span className="font-semibold">Row #{errRow.rowNumber}:</span>{' '}
                    {errRow.errors.join(' ')}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {importResult.duplicates.length > 0 ? (
            <div>
              <h3 className="text-sm font-semibold text-amber-800">Skipped Duplicate Rows</h3>
              <ul className="mt-2 space-y-1.5 text-xs text-amber-800">
                {importResult.duplicates.map((dupRow) => (
                  <li key={dupRow.rowNumber} className="rounded-lg bg-amber-50 px-3 py-2">
                    <span className="font-semibold">
                      Row #{dupRow.rowNumber} ({dupRow.data.companyName} — {dupRow.data.jobRole}):
                    </span>{' '}
                    {dupRow.duplicateReason}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
