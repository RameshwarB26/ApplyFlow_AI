import path from 'path';

export const MAX_RESUME_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_BULK_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeText(value: string | null | undefined): string {
  return (value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function normalizeEmail(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

export function normalizeUrl(value: string | null | undefined): string | null {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    const trackingParams = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
    for (const param of trackingParams) {
      parsed.searchParams.delete(param);
    }
    const normalized = parsed.toString().replace(/\/+$/, '').toLowerCase();
    return normalized || null;
  } catch {
    return trimmed.replace(/\/+$/, '').toLowerCase();
  }
}

export function isValidEmail(email: string): boolean {
  return EMAIL_REGEX.test(email.trim());
}

export function isValidHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function sanitizeOriginalFilename(filename: string): string {
  const base = path.basename(filename).replace(/[\x00-\x1f<>:"/\\|?*]+/g, '_').trim();
  return base || 'resume.pdf';
}

export function validatePdfFile(
  buffer: Buffer,
  originalName: string,
  mimeType: string
): { valid: boolean; error?: string } {
  const ext = path.extname(originalName).toLowerCase();
  if (ext !== '.pdf') {
    return { valid: false, error: 'Only .pdf files are allowed.' };
  }

  const allowedMimes = new Set(['application/pdf', 'application/x-pdf']);
  if (!allowedMimes.has(mimeType.toLowerCase())) {
    return { valid: false, error: 'Invalid MIME type. Expected application/pdf.' };
  }

  if (!buffer || buffer.length < 100) {
    return { valid: false, error: 'The uploaded PDF file is empty or corrupted.' };
  }

  if (buffer.length > MAX_RESUME_SIZE_BYTES) {
    return { valid: false, error: 'PDF file exceeds the 5 MB size limit.' };
  }

  // Verify PDF file signature (%PDF-)
  const header = buffer.subarray(0, 5).toString('ascii');
  if (header !== '%PDF-') {
    return { valid: false, error: 'Invalid PDF file signature.' };
  }

  // Verify PDF end-of-file marker within tail bytes
  const tailStart = Math.max(0, buffer.length - 2048);
  const tail = buffer.subarray(tailStart).toString('latin1');
  if (!tail.includes('%%EOF')) {
    return { valid: false, error: 'Invalid or truncated PDF structure.' };
  }

  return { valid: true };
}

export function normalizeStringList(input: unknown): string[] {
  let rawItems: string[] = [];

  if (Array.isArray(input)) {
    rawItems = input.map((item) => String(item ?? ''));
  } else if (typeof input === 'string') {
    rawItems = input.split(',');
  }

  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of rawItems) {
    const cleaned = item.trim().replace(/\s+/g, ' ');
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(cleaned);
    }
  }

  return result;
}

export function safeJsonParseArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item));
  }
  if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map((item) => String(item)) : [];
    } catch {
      return [];
    }
  }
  return [];
}
