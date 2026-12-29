import crypto from 'crypto';
import { env } from '../config/env';

const ENCRYPTED_PREFIX = 'enc:v1:';
const PLAIN_PREFIX = 'plain:';

function deriveKey(secret: string): Buffer {
  return crypto.scryptSync(secret, 'applyflow-oauth-token-salt', 32);
}

export function encryptToken(rawToken: string | null | undefined): string | null {
  if (!rawToken) return null;

  if (!env.tokenEncryptionKey) {
    return `${PLAIN_PREFIX}${rawToken}`;
  }

  const key = deriveKey(env.tokenEncryptionKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(rawToken, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${ENCRYPTED_PREFIX}${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptToken(storedValue: string | null | undefined): string | null {
  if (!storedValue) return null;

  if (storedValue.startsWith(PLAIN_PREFIX)) {
    return storedValue.slice(PLAIN_PREFIX.length);
  }

  if (storedValue.startsWith(ENCRYPTED_PREFIX)) {
    if (!env.tokenEncryptionKey) {
      throw new Error(
        'TOKEN_ENCRYPTION_KEY is required to decrypt stored Gmail OAuth tokens.'
      );
    }

    const parts = storedValue.slice(ENCRYPTED_PREFIX.length).split(':');
    if (parts.length !== 3) {
      throw new Error('Stored OAuth token format is invalid.');
    }

    const [ivHex, tagHex, dataHex] = parts;
    const key = deriveKey(env.tokenEncryptionKey);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));

    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  }

  // Backward-compatible fallback if unprefixed
  return storedValue;
}
