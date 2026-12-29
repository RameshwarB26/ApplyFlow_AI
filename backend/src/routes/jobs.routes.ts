import { Router, NextFunction, Request, Response } from 'express';
import multer from 'multer';
import {
  executeBulkImport,
  getSampleCsvTemplate,
  previewBulkImport,
} from '../services/bulkImport.service';
import {
  createManualJob,
  deleteJob,
  listJobs,
  updateJob,
} from '../services/jobs.service';
import { HttpError } from '../utils/httpError';
import { MAX_BULK_FILE_SIZE_BYTES } from '../utils/validation';

const router = Router();

const uploadSpreadsheet = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_BULK_FILE_SIZE_BYTES,
    files: 1,
  },
});

function parseIdParam(rawId: string): number {
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new HttpError(400, 'Invalid job ID.');
  }
  return id;
}

router.get('/bulk/template', (_req: Request, res: Response) => {
  const csv = getSampleCsvTemplate();
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="job_import_template.csv"');
  res.status(200).send(csv);
});

router.post(
  '/bulk/preview',
  uploadSpreadsheet.single('file'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const preview = await previewBulkImport(req.file);
      res.status(200).json(preview);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/bulk/import',
  uploadSpreadsheet.single('file'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await executeBulkImport(req.file);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const source = typeof req.query.source === 'string' ? req.query.source : undefined;
    const page = typeof req.query.page === 'string' ? Number(req.query.page) : 1;
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 25;

    const result = await listJobs({ search, source, page, limit });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const job = await createManualJob(req.body);
    res.status(201).json({ job });
  } catch (err) {
    next(err);
  }
});

router.put('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = parseIdParam(req.params.id);
    const job = await updateJob(id, req.body);
    res.status(200).json({ job });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = parseIdParam(req.params.id);
    await deleteJob(id);
    res.status(200).json({ deleted: true, id });
  } catch (err) {
    next(err);
  }
});

export default router;
