import path from 'path';
import * as XLSX from 'xlsx';
import { pool } from '../config/db';
import {
  BulkImportExecuteResponse,
  BulkImportPreviewResponse,
  BulkImportRowResult,
  JobInput,
  JobRecord,
} from '../types';
import { HttpError } from '../utils/httpError';
import { MAX_BULK_FILE_SIZE_BYTES, sanitizeOriginalFilename } from '../utils/validation';
import {
  checkInMemoryDuplicate,
  findDuplicateJobInDb,
  insertValidatedJob,
  NormalizedJobFields,
  validateJobInput,
} from './jobs.service';

const EXPECTED_HEADERS = [
  'company_name',
  'hr_name',
  'hr_email',
  'job_role',
  'job_description',
  'job_url',
  'location',
  'notes',
] as const;

interface ParsedRawRow {
  rowNumber: number;
  data: JobInput;
}

export function getSampleCsvTemplate(): string {
  const header = EXPECTED_HEADERS.join(',');
  const sampleRows = [
    [
      'Acme Technologies',
      'Priya Nair',
      'priya.nair@acmetech.example',
      'Full-Stack Software Engineer',
      '"Build scalable Next.js and Node.js applications backed by MySQL."',
      'https://careers.acmetech.example/jobs/fullstack-101',
      'Bengaluru / Remote',
      '"Matches TypeScript and MySQL experience"',
    ].join(','),
    [
      'Northstar Cloud',
      '',
      'talent@northstar.example',
      'Backend Node.js Engineer',
      '"Design REST APIs, database schemas, and background job pipelines."',
      'https://northstar.example/careers/backend-204',
      'Hyderabad',
      '',
    ].join(','),
  ];

  return [header, ...sampleRows].join('\r\n');
}

function normalizeHeaderKey(key: string): string {
  return key.trim().toLowerCase().replace(/\s+/g, '_');
}

function extractRawRowsFromBuffer(
  file: Express.Multer.File | undefined
): { filename: string; rows: ParsedRawRow[] } {
  if (!file) {
    throw new HttpError(400, 'Please select a CSV or XLSX file to upload.');
  }

  const ext = path.extname(file.originalname).toLowerCase();
  if (ext !== '.csv' && ext !== '.xlsx') {
    throw new HttpError(400, 'Only .csv and .xlsx files are supported.');
  }

  if (!file.buffer || file.buffer.length === 0) {
    throw new HttpError(400, 'The uploaded file is empty.');
  }

  if (file.buffer.length > MAX_BULK_FILE_SIZE_BYTES) {
    throw new HttpError(400, 'File exceeds the 5 MB size limit.');
  }

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(file.buffer, { type: 'buffer', raw: false });
  } catch {
    throw new HttpError(400, 'Could not parse the uploaded spreadsheet file.');
  }

  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new HttpError(400, 'The uploaded file does not contain any worksheets.');
  }

  const sheet = workbook.Sheets[firstSheetName];
  const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    blankrows: false,
  });

  if (rawMatrix.length < 2) {
    throw new HttpError(
      400,
      'Spreadsheet must contain a header row and at least one job data row.'
    );
  }

  const headerRow = (rawMatrix[0] || []).map((cell) => normalizeHeaderKey(String(cell ?? '')));
  const requiredColumns = ['company_name', 'hr_email', 'job_role', 'job_description'];
  const missingColumns = requiredColumns.filter((col) => !headerRow.includes(col));

  if (missingColumns.length > 0) {
    throw new HttpError(
      400,
      `Missing required column(s): ${missingColumns.join(', ')}. Download the sample CSV template for the expected format.`
    );
  }

  const colIndex = new Map<string, number>();
  headerRow.forEach((name, idx) => {
    if (name && !colIndex.has(name)) {
      colIndex.set(name, idx);
    }
  });

  const getCell = (row: unknown[], key: string): string => {
    const idx = colIndex.get(key);
    if (idx === undefined) return '';
    return String(row[idx] ?? '').trim();
  };

  const rows: ParsedRawRow[] = [];
  for (let i = 1; i < rawMatrix.length; i += 1) {
    const row = rawMatrix[i] || [];
    const hasAnyValue = row.some((cell) => String(cell ?? '').trim() !== '');
    if (!hasAnyValue) continue;

    rows.push({
      rowNumber: i + 1,
      data: {
        companyName: getCell(row, 'company_name'),
        hrName: getCell(row, 'hr_name') || null,
        hrEmail: getCell(row, 'hr_email'),
        jobRole: getCell(row, 'job_role'),
        jobDescription: getCell(row, 'job_description'),
        jobUrl: getCell(row, 'job_url') || null,
        location: getCell(row, 'location') || null,
        notes: getCell(row, 'notes') || null,
      },
    });
  }

  if (rows.length === 0) {
    throw new HttpError(400, 'No non-empty job rows found in the uploaded file.');
  }

  return {
    filename: sanitizeOriginalFilename(file.originalname),
    rows,
  };
}

export async function previewBulkImport(
  file: Express.Multer.File | undefined
): Promise<BulkImportPreviewResponse> {
  const { filename, rows } = extractRawRowsFromBuffer(file);

  const results: BulkImportRowResult[] = [];
  const acceptedInBatch: Array<{ rowNumber: number; sanitized: NormalizedJobFields }> = [];

  for (const row of rows) {
    const validation = validateJobInput(row.data);

    if (!validation.valid) {
      results.push({
        rowNumber: row.rowNumber,
        status: 'error',
        errors: validation.errors,
        data: row.data,
      });
      continue;
    }

    const dbDuplicate = await findDuplicateJobInDb(pool, validation.sanitized);
    if (dbDuplicate) {
      results.push({
        rowNumber: row.rowNumber,
        status: 'duplicate',
        errors: [],
        duplicateReason: `${dbDuplicate.reason} (existing job #${dbDuplicate.existingJobId})`,
        existingJobId: dbDuplicate.existingJobId,
        data: validation.sanitized,
      });
      continue;
    }

    const batchDup = acceptedInBatch.find(
      (item) => checkInMemoryDuplicate(validation.sanitized, item.sanitized) !== null
    );
    if (batchDup) {
      results.push({
        rowNumber: row.rowNumber,
        status: 'duplicate',
        errors: [],
        duplicateReason: `Duplicate of row ${batchDup.rowNumber} in this file`,
        data: validation.sanitized,
      });
      continue;
    }

    acceptedInBatch.push({ rowNumber: row.rowNumber, sanitized: validation.sanitized });
    results.push({
      rowNumber: row.rowNumber,
      status: 'valid',
      errors: [],
      data: validation.sanitized,
    });
  }

  return {
    filename,
    summary: {
      totalRows: results.length,
      validCount: results.filter((r) => r.status === 'valid').length,
      duplicateCount: results.filter((r) => r.status === 'duplicate').length,
      errorCount: results.filter((r) => r.status === 'error').length,
    },
    rows: results,
  };
}

export async function executeBulkImport(
  file: Express.Multer.File | undefined
): Promise<BulkImportExecuteResponse> {
  const { rows } = extractRawRowsFromBuffer(file);

  const importedJobs: JobRecord[] = [];
  const duplicates: BulkImportRowResult[] = [];
  const errors: BulkImportRowResult[] = [];
  const insertedInBatch: Array<{ rowNumber: number; sanitized: NormalizedJobFields }> = [];

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    for (const row of rows) {
      const validation = validateJobInput(row.data);

      if (!validation.valid) {
        errors.push({
          rowNumber: row.rowNumber,
          status: 'error',
          errors: validation.errors,
          data: row.data,
        });
        continue;
      }

      const dbDuplicate = await findDuplicateJobInDb(connection, validation.sanitized);
      if (dbDuplicate) {
        duplicates.push({
          rowNumber: row.rowNumber,
          status: 'duplicate',
          errors: [],
          duplicateReason: `${dbDuplicate.reason} (existing job #${dbDuplicate.existingJobId})`,
          existingJobId: dbDuplicate.existingJobId,
          data: validation.sanitized,
        });
        continue;
      }

      const batchDup = insertedInBatch.find(
        (item) => checkInMemoryDuplicate(validation.sanitized, item.sanitized) !== null
      );
      if (batchDup) {
        duplicates.push({
          rowNumber: row.rowNumber,
          status: 'duplicate',
          errors: [],
          duplicateReason: `Duplicate of row ${batchDup.rowNumber} in this file`,
          data: validation.sanitized,
        });
        continue;
      }

      const inserted = await insertValidatedJob(connection, validation.sanitized, 'bulk');
      insertedInBatch.push({ rowNumber: row.rowNumber, sanitized: validation.sanitized });
      importedJobs.push(inserted);
    }

    await connection.commit();
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }

  return {
    summary: {
      totalRows: rows.length,
      importedCount: importedJobs.length,
      duplicateCount: duplicates.length,
      failedCount: errors.length,
    },
    importedJobs,
    duplicates,
    errors,
  };
}
