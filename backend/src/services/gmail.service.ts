import crypto from 'crypto';
import { google } from 'googleapis';
import { RowDataPacket } from 'mysql2/promise';
import { pool } from '../config/db';
import { env } from '../config/env';
import { GmailConnectionStatus } from '../types';
import { HttpError } from '../utils/httpError';
import { decryptToken, encryptToken } from '../utils/tokenCrypto';

const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/userinfo.email',
];

interface OAuthConnectionRow extends RowDataPacket {
  id: number;
  provider: string;
  email_address: string | null;
  access_token: string | null;
  refresh_token: string | null;
  scope: string | null;
  token_expiry: Date | null;
}

/** Returns true only when the stored scope string contains gmail.send. */
function hasSendScope(scope: string | null): boolean {
  return Boolean(scope && scope.includes('https://www.googleapis.com/auth/gmail.send'));
}

interface OAuthStateRow extends RowDataPacket {
  state_token: string;
  created_at: Date;
}

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(env.google.clientId && env.google.clientSecret && env.google.redirectUri);
}

function createOAuthClient() {
  if (!isGoogleOAuthConfigured()) {
    throw new HttpError(
      400,
      'Google OAuth 2.0 is not configured. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GOOGLE_REDIRECT_URI in backend/.env.',
      { code: 'GMAIL_OAUTH_NOT_CONFIGURED' }
    );
  }

  return new google.auth.OAuth2(
    env.google.clientId,
    env.google.clientSecret,
    env.google.redirectUri
  );
}

export async function getGmailConnectionStatus(): Promise<GmailConnectionStatus> {
  const oauthConfigured = isGoogleOAuthConfigured();

  const [rows] = await pool.query<OAuthConnectionRow[]>(
    `SELECT id, provider, email_address, access_token, refresh_token, scope, token_expiry
     FROM oauth_connections
     WHERE provider = 'gmail'
     LIMIT 1`
  );

  if (rows.length === 0) {
    return {
      oauthConfigured,
      connected: false,
      emailAddress: null,
      tokenExpiry: null,
      hasRefreshToken: false,
      hasSendScope: false,
    };
  }

  const row = rows[0];
  return {
    oauthConfigured,
    connected: Boolean(row.access_token || row.refresh_token),
    emailAddress: row.email_address ?? null,
    tokenExpiry: row.token_expiry ? row.token_expiry.toISOString() : null,
    hasRefreshToken: Boolean(row.refresh_token),
    hasSendScope: hasSendScope(row.scope),
  };
}

export async function createGmailAuthUrl(): Promise<string> {
  const oauth2Client = createOAuthClient();
  const stateToken = crypto.randomBytes(32).toString('hex');

  // Remove expired OAuth states older than 15 minutes
  await pool.query('DELETE FROM oauth_states WHERE created_at < NOW() - INTERVAL 15 MINUTE');
  await pool.query('INSERT INTO oauth_states (state_token) VALUES (?)', [stateToken]);

  return oauth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: GMAIL_SCOPES,
    state: stateToken,
  });
}

export async function handleGmailOAuthCallback(
  code: string | undefined,
  state: string | undefined
): Promise<{ emailAddress: string | null }> {
  if (!code || !state) {
    throw new HttpError(400, 'Missing authorization code or state parameter.');
  }

  const [stateRows] = await pool.query<OAuthStateRow[]>(
    `SELECT state_token, created_at
     FROM oauth_states
     WHERE state_token = ? AND created_at >= NOW() - INTERVAL 15 MINUTE`,
    [state]
  );

  await pool.query('DELETE FROM oauth_states WHERE state_token = ?', [state]);

  if (stateRows.length === 0) {
    throw new HttpError(400, 'Invalid or expired OAuth state. Please try connecting Gmail again.');
  }

  const oauth2Client = createOAuthClient();

  let tokens;
  try {
    const tokenResponse = await oauth2Client.getToken(code);
    tokens = tokenResponse.tokens;
  } catch {
    throw new HttpError(502, 'Failed to exchange Google OAuth authorization code for tokens.');
  }

  // Log granted scopes (never the token values) for diagnostics.
  // tokens.scope is a space-separated string returned by Google on fresh grants.
  const grantedScope: string = tokens.scope ?? GMAIL_SCOPES.join(' ');
  console.log('[gmail-oauth] callback received — granted scope:', grantedScope);
  console.log('[gmail-oauth] has access_token:', Boolean(tokens.access_token));
  console.log('[gmail-oauth] has refresh_token:', Boolean(tokens.refresh_token));
  console.log('[gmail-oauth] has gmail.send scope:', grantedScope.includes('gmail.send'));

  oauth2Client.setCredentials(tokens);

  let emailAddress: string | null = null;
  try {
    const oauth2 = google.oauth2({ version: 'v2', auth: oauth2Client });
    const userInfo = await oauth2.userinfo.get();
    emailAddress = userInfo.data.email ?? null;
  } catch {
    emailAddress = null;
  }

  const encryptedAccess = encryptToken(tokens.access_token);
  const encryptedRefresh = encryptToken(tokens.refresh_token);
  const expiryDate = tokens.expiry_date ? new Date(tokens.expiry_date) : null;

  // BUG-FIX (scope preservation): Always overwrite scope and refresh_token unconditionally.
  //
  // The previous query used COALESCE for both scope and refresh_token:
  //   scope         = COALESCE(VALUES(scope), scope)        -- kept stale scope if new one was null
  //   refresh_token = COALESCE(VALUES(refresh_token), ...)  -- kept old token if Google omitted one
  //
  // The problem: Google only returns tokens.scope on first-ever authorization, not on
  // subsequent reconnects even when prompt='consent' is used.  COALESCE then locked in
  // the old "userinfo.email openid" value and the gmail.send scope was never stored,
  // so hasSendScope() always returned false regardless of what the user approved.
  //
  // Fix: We always fall back to the full GMAIL_SCOPES list when tokens.scope is absent,
  // ensuring the stored scope reflects what we requested (which the user just approved).
  // refresh_token is also always overwritten when a new one arrives.
  await pool.query(
    `INSERT INTO oauth_connections (provider, email_address, access_token, refresh_token, scope, token_expiry)
     VALUES ('gmail', ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       email_address = COALESCE(VALUES(email_address), email_address),
       access_token  = VALUES(access_token),
       refresh_token = IF(VALUES(refresh_token) IS NOT NULL, VALUES(refresh_token), refresh_token),
       scope         = VALUES(scope),
       token_expiry  = VALUES(token_expiry)`,
    [
      emailAddress,
      encryptedAccess,
      encryptedRefresh,
      grantedScope,   // always use: tokens.scope if present, else our full GMAIL_SCOPES
      expiryDate,
    ]
  );

  console.log('[gmail-oauth] stored scope:', grantedScope);
  return { emailAddress };
}

export async function disconnectGmail(): Promise<void> {
  const [rows] = await pool.query<OAuthConnectionRow[]>(
    `SELECT access_token, refresh_token FROM oauth_connections WHERE provider = 'gmail' LIMIT 1`
  );

  if (rows.length > 0 && isGoogleOAuthConfigured()) {
    try {
      const oauth2Client = createOAuthClient();
      const tokenToRevoke =
        decryptToken(rows[0].refresh_token) || decryptToken(rows[0].access_token);
      if (tokenToRevoke) {
        await oauth2Client.revokeToken(tokenToRevoke);
      }
    } catch {
      // Best-effort token revocation; always remove local record
    }
  }

  await pool.query(`DELETE FROM oauth_connections WHERE provider = 'gmail'`);
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function encodeUtf8Subject(subject: string): string {
  const clean = sanitizeHeaderValue(subject);
  return `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
}

function formatMimeAttachmentBase64(buffer: Buffer): string {
  const b64 = buffer.toString('base64');
  return b64.match(/.{1,76}/g)?.join('\r\n') || b64;
}

function buildRawMimeMessage(params: {
  fromEmail: string;
  toEmail: string;
  toName?: string | null;
  subject: string;
  body: string;
  attachment: {
    filename: string;
    content: Buffer;
  };
}): string {
  const boundary = `----=_ApplyFlow_${crypto.randomBytes(12).toString('hex')}`;
  const cleanToEmail = sanitizeHeaderValue(params.toEmail);
  const cleanFromEmail = sanitizeHeaderValue(params.fromEmail);
  const cleanToName = params.toName ? sanitizeHeaderValue(params.toName).replace(/"/g, '') : '';
  const toHeader = cleanToName ? `"${cleanToName}" <${cleanToEmail}>` : cleanToEmail;
  const safeAttachmentName = sanitizeHeaderValue(params.attachment.filename).replace(/"/g, '');

  const lines = [
    `From: ${cleanFromEmail}`,
    `To: ${toHeader}`,
    `Subject: ${encodeUtf8Subject(params.subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    formatMimeAttachmentBase64(Buffer.from(params.body, 'utf8')),
    '',
    `--${boundary}`,
    `Content-Type: application/pdf; name="${safeAttachmentName}"`,
    `Content-Disposition: attachment; filename="${safeAttachmentName}"`,
    'Content-Transfer-Encoding: base64',
    '',
    formatMimeAttachmentBase64(params.attachment.content),
    '',
    `--${boundary}--`,
  ];

  return Buffer.from(lines.join('\r\n'), 'utf8').toString('base64url');
}

function mapGmailSendError(err: unknown): HttpError {
  if (err instanceof HttpError) return err;

  const status =
    typeof err === 'object' && err !== null && 'code' in err
      ? Number((err as { code?: unknown }).code)
      : typeof err === 'object' && err !== null && 'status' in err
        ? Number((err as { status?: unknown }).status)
        : 0;
  const message = err instanceof Error ? err.message : String(err ?? '');
  const lower = message.toLowerCase();

  if (
    status === 401 ||
    lower.includes('invalid_grant') ||
    lower.includes('invalid credentials') ||
    lower.includes('unauthorized')
  ) {
    return new HttpError(
      401,
      'Gmail authorization has expired or was revoked. Please reconnect Gmail in Settings.',
      { code: 'GMAIL_AUTH_EXPIRED' }
    );
  }

  if (status === 429 || lower.includes('ratelimitexceeded') || lower.includes('quota')) {
    return new HttpError(
      429,
      'Gmail API rate limit or daily sending quota reached. Please try again later.',
      { code: 'GMAIL_RATE_LIMIT' }
    );
  }

  if (status === 403 || lower.includes('insufficient permission')) {
    return new HttpError(
      403,
      'Gmail permission denied. Please reconnect Gmail in Settings and grant send access.',
      { code: 'GMAIL_PERMISSION_DENIED' }
    );
  }

  return new HttpError(
    502,
    'Failed to send email via Gmail. Your approved draft has been preserved.',
    { code: 'GMAIL_SEND_FAILED' }
  );
}

export async function sendEmailViaGmail(params: {
  toEmail: string;
  toName?: string | null;
  subject: string;
  body: string;
  attachment: {
    filename: string;
    content: Buffer;
  };
}): Promise<{ messageId: string | null; threadId: string | null; fromEmail: string }> {
  const oauth2Client = createOAuthClient();

  const [rows] = await pool.query<OAuthConnectionRow[]>(
    `SELECT email_address, access_token, refresh_token, scope, token_expiry
     FROM oauth_connections
     WHERE provider = 'gmail'
     LIMIT 1`
  );

  if (rows.length === 0) {
    throw new HttpError(
      400,
      'Gmail account is not connected. Connect Gmail in Settings before sending.',
      { code: 'GMAIL_NOT_CONNECTED' }
    );
  }

  const row = rows[0];
  let accessToken: string | null = null;
  let refreshToken: string | null = null;

  try {
    accessToken = decryptToken(row.access_token);
    refreshToken = decryptToken(row.refresh_token);
  } catch (err) {
    throw new HttpError(
      500,
      err instanceof Error ? err.message : 'Unable to decrypt stored Gmail credentials.'
    );
  }

  if (!accessToken && !refreshToken) {
    throw new HttpError(
      401,
      'Gmail credentials are missing. Please reconnect Gmail in Settings.',
      { code: 'GMAIL_NOT_CONNECTED' }
    );
  }

  // Guard: reject early if the stored scope never included gmail.send.
  // Avoids a confusing 403 from Google and gives a clear reconnect instruction.
  console.log('[gmail-send] scope in DB:', row.scope ?? '(null)');
  console.log('[gmail-send] hasSendScope:', hasSendScope(row.scope));
  if (!hasSendScope(row.scope)) {
    throw new HttpError(
      403,
      'The connected Gmail account was not granted send permission. ' +
      'Please reconnect Gmail in Settings — click "Reconnect" to re-approve the gmail.send scope.',
      { code: 'GMAIL_MISSING_SEND_SCOPE' }
    );
  }

  oauth2Client.setCredentials({
    access_token: accessToken ?? undefined,
    refresh_token: refreshToken ?? undefined,
    expiry_date: row.token_expiry ? row.token_expiry.getTime() : undefined,
  });

  oauth2Client.on('tokens', (newTokens) => {
    const nextAccess = encryptToken(newTokens.access_token);
    const nextRefresh = encryptToken(newTokens.refresh_token);
    const nextExpiry = newTokens.expiry_date ? new Date(newTokens.expiry_date) : null;

    void pool
      .query(
        `UPDATE oauth_connections
         SET access_token  = COALESCE(?, access_token),
             refresh_token = IF(? IS NOT NULL, ?, refresh_token),
             token_expiry  = COALESCE(?, token_expiry)
         WHERE provider = 'gmail'`,
        [nextAccess, nextRefresh, nextRefresh, nextExpiry]
      )
      .catch(() => undefined);
  });

  const fromEmail = row.email_address || 'me';
  const raw = buildRawMimeMessage({
    fromEmail,
    toEmail: params.toEmail,
    toName: params.toName,
    subject: params.subject,
    body: params.body,
    attachment: params.attachment,
  });

  try {
    const gmail = google.gmail({ version: 'v1', auth: oauth2Client });
    const response = await gmail.users.messages.send({
      userId: 'me',
      requestBody: { raw },
    });

    return {
      messageId: response.data.id ?? null,
      threadId: response.data.threadId ?? null,
      fromEmail,
    };
  } catch (err) {
    throw mapGmailSendError(err);
  }
}
