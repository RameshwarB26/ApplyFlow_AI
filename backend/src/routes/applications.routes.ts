import { Router, NextFunction, Request, Response } from 'express';
import {
  approveApplicationDraft,
  approveApplicationDrafts,
  deleteApplicationDraft,
  generateDraftForJob,
  listApplications,
  rejectApplicationDraft,
  sendApprovedApplication,
  sendApprovedApplications,
  updateApplicationDraft,
} from '../services/applications.service';
import { enqueueDraftJobs, getDraftQueueSnapshot } from '../services/draftQueue.service';
import { HttpError } from '../utils/httpError';

const router = Router();

function parseIdParam(rawId: string): number {
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new HttpError(400, 'Invalid application ID.');
  }
  return id;
}

function parseApplicationIds(rawIds: unknown): number[] {
  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    throw new HttpError(400, 'At least one application ID is required.');
  }

  const ids = rawIds.map((id) => Number(id));
  if (ids.some((id) => !Number.isInteger(id) || id <= 0)) {
    throw new HttpError(400, 'All application IDs must be positive integers.');
  }
  return [...new Set(ids)];
}

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const page = typeof req.query.page === 'string' ? Number(req.query.page) : 1;
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 25;

    const result = await listApplications({ status, search, page, limit });
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/queue', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const queue = await getDraftQueueSnapshot();
    res.status(200).json(queue);
  } catch (err) {
    next(err);
  }
});

router.post('/generate-batch', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rawIds = Array.isArray(req.body?.jobIds) ? req.body.jobIds : [];
    const result = await enqueueDraftJobs({
      jobIds: rawIds.map((id: unknown) => Number(id)),
      allUndrafted: req.body?.allUndrafted === true,
      resumeId: req.body?.resumeId ? Number(req.body.resumeId) : null,
      preferenceId: req.body?.preferenceId ? Number(req.body.preferenceId) : null,
    });
    res.status(202).json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/generate', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await generateDraftForJob({
      jobId: Number(req.body?.jobId),
      resumeId: req.body?.resumeId ? Number(req.body.resumeId) : null,
      preferenceId: req.body?.preferenceId ? Number(req.body.preferenceId) : null,
      regenerate: req.body?.regenerate === true,
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

router.put('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = parseIdParam(req.params.id);
    const application = await updateApplicationDraft(id, {
      emailSubject: req.body?.emailSubject,
      emailBody: req.body?.emailBody,
      resumeId:
        req.body?.resumeId !== undefined && req.body?.resumeId !== null
          ? Number(req.body.resumeId)
          : undefined,
    });
    res.status(200).json({ application });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/approve', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = parseIdParam(req.params.id);
    const application = await approveApplicationDraft(id);
    res.status(200).json({ application });
  } catch (err) {
    next(err);
  }
});

router.post('/approve-batch', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const results = await approveApplicationDrafts(parseApplicationIds(req.body?.applicationIds));
    res.status(200).json({ results });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/reject', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = parseIdParam(req.params.id);
    const application = await rejectApplicationDraft(id);
    res.status(200).json({ application });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/send', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = parseIdParam(req.params.id);
    const application = await sendApprovedApplication(id);
    res.status(200).json({ application });
  } catch (err) {
    next(err);
  }
});

router.post('/send-batch', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const results = await sendApprovedApplications(parseApplicationIds(req.body?.applicationIds));
    res.status(200).json({ results });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = parseIdParam(req.params.id);
    await deleteApplicationDraft(id);
    res.status(200).json({ deleted: true, id });
  } catch (err) {
    next(err);
  }
});

export default router;
