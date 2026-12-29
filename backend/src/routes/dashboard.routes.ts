import { Router, Request, Response, NextFunction } from 'express';
import { getDashboardOverview } from '../services/dashboard.service';

const router = Router();

router.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const overview = await getDashboardOverview();
    res.status(200).json(overview);
  } catch (err) {
    next(err);
  }
});

export default router;
