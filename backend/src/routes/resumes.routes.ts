import fs from 'fs';
import { Router, NextFunction, Request, Response } from 'express';
import multer from 'multer';
import {
  analyzeAndCacheResume,
  deleteResume,
  getResumeFileInfo,
  listResumes,
  setDefaultResume,
  uploadResume,
} from '../services/resume.service';
import { HttpError } from '../utils/httpError';
import { MAX_RESUME_SIZE_BYTES } from '../utils/validation';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_RESUME_SIZE_BYTES,
    files: 1,
  },
});

function parseIdParam(rawId: string): number {
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new HttpError(400, 'Invalid resume ID.');
  }
  return id;
}

router.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const resumes = await listResumes();
    res.status(200).json({ resumes });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/',
  upload.single('file'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const setAsDefault =
        req.body?.setAsDefault === 'true' || req.body?.setAsDefault === true;
      const resume = await uploadResume(req.file, setAsDefault);
      res.status(201).json({ resume });
    } catch (err) {
      next(err);
    }
  }
);

router.post('/:id/analyze', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = parseIdParam(req.params.id);
    const forceRefresh = req.body?.forceRefresh === true;
    const result = await analyzeAndCacheResume(id, forceRefresh);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/default', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = parseIdParam(req.params.id);
    const resume = await setDefaultResume(id);
    res.status(200).json({ resume });
  } catch (err) {
    next(err);
  }
});

router.get('/:id/file', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = parseIdParam(req.params.id);
    const fileInfo = await getResumeFileInfo(id);
    const isDownload = req.query.download === '1' || req.query.download === 'true';
    const disposition = isDownload ? 'attachment' : 'inline';
    const safeQuotedName = fileInfo.downloadName.replace(/"/g, '');

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', String(fileInfo.fileSize));
    res.setHeader('Content-Disposition', `${disposition}; filename="${safeQuotedName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');

    const stream = fs.createReadStream(fileInfo.absolutePath);
    stream.on('error', (err) => next(err));
    stream.pipe(res);
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = parseIdParam(req.params.id);
    await deleteResume(id);
    res.status(200).json({ deleted: true, id });
  } catch (err) {
    next(err);
  }
});

export default router;
