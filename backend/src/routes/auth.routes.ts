import { Router, NextFunction, Request, Response } from 'express';
import { env } from '../config/env';
import { getGeminiStatus } from '../services/gemini.service';
import {
  createGmailAuthUrl,
  disconnectGmail,
  getGmailConnectionStatus,
  handleGmailOAuthCallback,
} from '../services/gmail.service';

const router = Router();

router.get('/google/status', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const gmail = await getGmailConnectionStatus();
    const gemini = getGeminiStatus();
    res.status(200).json({ gmail, gemini });
  } catch (err) {
    next(err);
  }
});

router.get('/google', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const authUrl = await createGmailAuthUrl();
    if (req.query.format === 'json') {
      res.status(200).json({ authUrl });
      return;
    }
    res.redirect(authUrl);
  } catch (err) {
    next(err);
  }
});

router.get('/google/callback', async (req: Request, res: Response) => {
  const frontendSettingsUrl = `${env.corsOrigin.replace(/\/$/, '')}/settings`;
  const oauthError = typeof req.query.error === 'string' ? req.query.error : '';

  if (oauthError) {
    const message =
      oauthError === 'access_denied'
        ? 'Google authorization was cancelled.'
        : `Google OAuth error: ${oauthError}`;
    res.redirect(`${frontendSettingsUrl}?gmail_error=${encodeURIComponent(message)}`);
    return;
  }

  try {
    const code = typeof req.query.code === 'string' ? req.query.code : undefined;
    const state = typeof req.query.state === 'string' ? req.query.state : undefined;
    const { emailAddress } = await handleGmailOAuthCallback(code, state);
    const query = emailAddress
      ? `gmail=connected&email=${encodeURIComponent(emailAddress)}`
      : 'gmail=connected';
    res.redirect(`${frontendSettingsUrl}?${query}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to connect Gmail.';
    res.redirect(`${frontendSettingsUrl}?gmail_error=${encodeURIComponent(message)}`);
  }
});

router.post('/google/disconnect', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    await disconnectGmail();
    res.status(200).json({ disconnected: true });
  } catch (err) {
    next(err);
  }
});

export default router;
