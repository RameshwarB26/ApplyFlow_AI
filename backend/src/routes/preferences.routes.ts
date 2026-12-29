import { Router, NextFunction, Request, Response } from 'express';
import {
  createPreference,
  deletePreference,
  listPreferences,
  updatePreference,
} from '../services/preferences.service';
import { HttpError } from '../utils/httpError';

const router = Router();

function parseIdParam(rawId: string): number {
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new HttpError(400, 'Invalid preference ID.');
  }
  return id;
}

router.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const preferences = await listPreferences();
    res.status(200).json({ preferences });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const preference = await createPreference(req.body);
    res.status(201).json({ preference });
  } catch (err) {
    next(err);
  }
});

router.put('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = parseIdParam(req.params.id);
    const preference = await updatePreference(id, req.body);
    res.status(200).json({ preference });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const id = parseIdParam(req.params.id);
    await deletePreference(id);
    res.status(200).json({ deleted: true, id });
  } catch (err) {
    next(err);
  }
});

export default router;
