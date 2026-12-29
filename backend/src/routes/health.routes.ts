import { Router, Request, Response } from 'express';
import { checkDatabaseConnection } from '../config/db';
import { getGeminiStatus } from '../services/gemini.service';
import { getGmailConnectionStatus } from '../services/gmail.service';

const router = Router();

router.get('/', async (_req: Request, res: Response) => {
  const database = await checkDatabaseConnection();
  const gemini = getGeminiStatus();

  let gmail = {
    oauthConfigured: false,
    connected: false,
    emailAddress: null as string | null,
    tokenExpiry: null as string | null,
    hasRefreshToken: false,
  };

  if (database.connected) {
    try {
      gmail = await getGmailConnectionStatus();
    } catch {
      // Keep default status if table check fails
    }
  }

  res.status(200).json({
    status: 'ok',
    service: 'job-automation-backend',
    phase: 7,
    timestamp: new Date().toISOString(),
    database,
    gemini,
    gmail,
  });
});

export default router;
