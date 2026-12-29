import type { GoogleGenAI } from '@google/genai' with { 'resolution-mode': 'import' };
import { PDFParse } from 'pdf-parse';
import { env } from '../config/env';
import {
  GeminiStatus,
  JobPreferenceRecord,
  JobRecord,
  MatchAnalysis,
  ResumeProfile,
} from '../types';
import { HttpError } from '../utils/httpError';

export interface GeneratedDraftResult {
  matchScore: number;
  matchAnalysis: MatchAnalysis;
  emailSubject: string;
  emailBody: string;
  aiModel: string;
}

export function getGeminiStatus(): GeminiStatus {
  return {
    configured: Boolean(env.gemini.apiKey),
    provider: env.gemini.provider,
    model: env.gemini.model,
  };
}

async function getGeminiClient(): Promise<{ client: GoogleGenAI; model: string }> {
  if (!env.gemini.apiKey) {
    throw new HttpError(
      400,
      'Gemini API key is not configured. Set GEMINI_API_KEY in backend/.env.',
      { code: 'GEMINI_NOT_CONFIGURED' }
    );
  }

  const { GoogleGenAI } = await import('@google/genai');
  return {
    client: new GoogleGenAI({ apiKey: env.gemini.apiKey }),
    model: env.gemini.model,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableGeminiError(err: HttpError): boolean {
  return err.statusCode === 429 || err.statusCode === 503;
}

async function generateContentWithRetry(
  client: GoogleGenAI,
  model: string,
  contents: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>,
  temperature: number
) {
  const maxAttempts = 3;
  let lastError: HttpError | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await client.models.generateContent({
        model,
        contents,
        config: {
          temperature,
          responseMimeType: 'application/json',
        },
      });
    } catch (err) {
      const mapped = mapGeminiError(err);
      lastError = mapped;
      if (!isRetryableGeminiError(mapped) || attempt === maxAttempts) {
        throw mapped;
      }
      const backoffMs = mapped.statusCode === 429 ? 2000 * 2 ** (attempt - 1) : 1000 * attempt;
      await sleep(backoffMs);
    }
  }

  throw lastError ?? new HttpError(503, 'Gemini AI service failed to complete the request.');
}

function mapGeminiError(err: unknown): HttpError {
  if (err instanceof HttpError) return err;

  const status =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : 0;
  const rawMessage = err instanceof Error ? err.message : String(err ?? '');
  const lower = rawMessage.toLowerCase();

  if (
    status === 429 ||
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  ) {
    return new HttpError(
      429,
      `Gemini API quota or rate limit exceeded for model "${env.gemini.model}". Please wait and retry or check your Gemini quota. No paid fallback model was invoked.`,
      { code: 'GEMINI_QUOTA_EXCEEDED', retryable: true }
    );
  }

  if (
    status === 401 ||
    status === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission denied')
  ) {
    return new HttpError(
      502,
      'Gemini API rejected the configured key. Please verify GEMINI_API_KEY in backend/.env.',
      { code: 'GEMINI_AUTH_ERROR' }
    );
  }

  if (status === 404 || lower.includes('not found for api version')) {
    return new HttpError(
      400,
      `Configured Gemini model "${env.gemini.model}" is unavailable. Check GEMINI_MODEL in backend/.env.`,
      { code: 'GEMINI_MODEL_ERROR' }
    );
  }

  return new HttpError(
    503,
    'Gemini AI service failed to complete the request. Please try again shortly.',
    { code: 'GEMINI_UNAVAILABLE', retryable: true }
  );
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }
  return trimmed;
}

function parseJsonResponse<T>(text: string | undefined): T {
  if (!text || !text.trim()) {
    throw new HttpError(502, 'Gemini returned an empty response. Please try again.');
  }
  try {
    return JSON.parse(stripJsonCodeFences(text)) as T;
  } catch {
    throw new HttpError(502, 'Gemini returned malformed JSON. Please retry.');
  }
}

export async function extractPdfTextLocally(pdfBuffer: Buffer): Promise<string> {
  const parser = new PDFParse({ data: pdfBuffer });
  try {
    const result = await parser.getText();
    return (result.text || '').replace(/\r\n/g, '\n').trim();
  } catch {
    return '';
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}

function sanitizeStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => String(item ?? '').trim())
    .filter(Boolean);
}

function normalizeResumeProfile(raw: Partial<ResumeProfile>): ResumeProfile {
  return {
    candidateName: raw.candidateName ? String(raw.candidateName).trim() : null,
    email: raw.email ? String(raw.email).trim() : null,
    phone: raw.phone ? String(raw.phone).trim() : null,
    location: raw.location ? String(raw.location).trim() : null,
    summary: raw.summary ? String(raw.summary).trim() : '',
    skills: sanitizeStringArray(raw.skills),
    experience: Array.isArray(raw.experience)
      ? raw.experience.map((item) => ({
          company: String(item?.company ?? '').trim(),
          role: String(item?.role ?? '').trim(),
          duration: String(item?.duration ?? '').trim(),
          highlights: sanitizeStringArray(item?.highlights),
        }))
      : [],
    projects: Array.isArray(raw.projects)
      ? raw.projects.map((item) => ({
          name: String(item?.name ?? '').trim(),
          technologies: sanitizeStringArray(item?.technologies),
          highlights: sanitizeStringArray(item?.highlights),
        }))
      : [],
    education: Array.isArray(raw.education)
      ? raw.education.map((item) => ({
          institution: String(item?.institution ?? '').trim(),
          degree: String(item?.degree ?? '').trim(),
          year: String(item?.year ?? '').trim(),
        }))
      : [],
    certifications: sanitizeStringArray(raw.certifications),
    achievements: sanitizeStringArray(raw.achievements),
  };
}

export async function analyzeResumeWithGemini(
  pdfBuffer: Buffer,
  localText: string
): Promise<{ profile: ResumeProfile; canonicalText: string; model: string }> {
  const { client, model } = await getGeminiClient();

  const instruction = `
You are a strict, factual resume parser.
Extract a structured JSON profile from the provided candidate resume.

STRICT GROUNDING RULES:
1. Extract ONLY facts explicitly written in the resume.
2. NEVER invent, infer, embellish, or extrapolate skills, companies, job titles, dates, metrics, certifications, or achievements.
3. If a field is not present in the resume, return null (for scalar fields) or [] (for arrays).
4. Return valid JSON matching this exact shape:
{
  "candidateName": string | null,
  "email": string | null,
  "phone": string | null,
  "location": string | null,
  "summary": string,
  "skills": string[],
  "experience": [{ "company": string, "role": string, "duration": string, "highlights": string[] }],
  "projects": [{ "name": string, "technologies": string[], "highlights": string[] }],
  "education": [{ "institution": string, "degree": string, "year": string }],
  "certifications": string[],
  "achievements": string[]
}`.trim();

  const contents =
    localText.length >= 80
      ? [
          {
            text: `${instruction}\n\n--- RESUME TEXT ---\n${localText.slice(0, 30000)}`,
          },
        ]
      : [
          {
            inlineData: {
              mimeType: 'application/pdf',
              data: pdfBuffer.toString('base64'),
            },
          },
          { text: instruction },
        ];

  try {
    const response = await generateContentWithRetry(client, model, contents, 0.1);

    const parsed = parseJsonResponse<Partial<ResumeProfile>>(response.text);
    const profile = normalizeResumeProfile(parsed);
    const canonicalText = localText || buildCanonicalTextFromProfile(profile);

    return {
      profile,
      canonicalText,
      model,
    };
  } catch (err) {
    throw mapGeminiError(err);
  }
}

function buildCanonicalTextFromProfile(profile: ResumeProfile): string {
  const parts: string[] = [];
  if (profile.candidateName) parts.push(`Name: ${profile.candidateName}`);
  if (profile.summary) parts.push(`Summary: ${profile.summary}`);
  if (profile.skills.length > 0) parts.push(`Skills: ${profile.skills.join(', ')}`);
  for (const exp of profile.experience) {
    parts.push(`${exp.role} at ${exp.company} (${exp.duration}): ${exp.highlights.join('; ')}`);
  }
  for (const proj of profile.projects) {
    parts.push(`Project ${proj.name} [${proj.technologies.join(', ')}]: ${proj.highlights.join('; ')}`);
  }
  return parts.join('\n').trim();
}

export async function generateApplicationEmailWithGemini(params: {
  resumeProfile: ResumeProfile;
  job: JobRecord;
  preference: JobPreferenceRecord | null;
}): Promise<GeneratedDraftResult> {
  const { client, model } = await getGeminiClient();
  const { resumeProfile, job, preference } = params;

  const hrGreetingRule = job.hrName
    ? `Address the recipient by their verified name: "Dear ${job.hrName},"`
    : `No HR name was provided. Use a neutral professional greeting like "Dear Hiring Team," or "Dear ${job.companyName} Hiring Team,". NEVER invent a person's name.`;

  const signOffName = resumeProfile.candidateName || 'Candidate';

  const prompt = `
You are an expert career assistant helping a candidate write a personalized, concise, high-signal job application email.

STRICT TRUTHFULNESS & GROUNDING RULES (NON-NEGOTIABLE):
1. Use ONLY verified skills, experience, projects, education, certifications, and achievements present in the CANDIDATE RESUME PROFILE JSON below.
2. NEVER invent, exaggerate, or assume years of experience, companies, job titles, metrics, achievements, tools, or skills not explicitly in the resume profile.
3. ${hrGreetingRule}
4. If the job requires a skill not in the resume profile, list it honestly in "missingSkills" — NEVER claim the candidate has it in the email body.
5. Keep the email concise (140-220 words), natural, tailored to the company and role, and mention that the PDF resume is attached.
6. Sign off cleanly using "${signOffName}"${resumeProfile.email ? ` and contact info only if present in the resume` : ''}.
7. Return valid JSON matching this exact structure:
{
  "matchScore": number (integer 0-100),
  "fitVerdict": "Strong Fit" | "Good Fit" | "Moderate Fit" | "Partial Fit",
  "matchSummary": string (2-3 factual sentences),
  "matchedSkills": string[],
  "missingSkills": string[],
  "verifiedHighlightsUsed": string[] (specific facts from the resume cited in the email),
  "emailSubject": string (professional subject line mentioning role and candidate name if known),
  "emailBody": string (plain text email body ready for review, no markdown formatting)
}

--- CANDIDATE VERIFIED RESUME PROFILE ---
${JSON.stringify(resumeProfile, null, 2)}

--- CANDIDATE JOB PREFERENCES (context only; do not claim skills absent from resume) ---
${preference ? JSON.stringify(preference, null, 2) : 'None provided'}

--- TARGET JOB OPPORTUNITY ---
Company: ${job.companyName}
Role: ${job.jobRole}
HR Name: ${job.hrName || 'Not provided'}
Location: ${job.location || 'Not specified'}
Job Description:
${job.jobDescription.slice(0, 12000)}
${job.notes ? `\nCandidate Notes:\n${job.notes}` : ''}
`.trim();

  interface RawEmailResponse {
    matchScore?: number;
    fitVerdict?: MatchAnalysis['fitVerdict'];
    matchSummary?: string;
    matchedSkills?: string[];
    missingSkills?: string[];
    verifiedHighlightsUsed?: string[];
    emailSubject?: string;
    emailBody?: string;
  }

  try {
    const response = await generateContentWithRetry(client, model, [{ text: prompt }], 0.25);

    const parsed = parseJsonResponse<RawEmailResponse>(response.text);
    const rawScore = Number(parsed.matchScore);
    const matchScore = Number.isFinite(rawScore)
      ? Math.max(0, Math.min(100, Math.round(rawScore)))
      : 50;

    const allowedVerdicts = new Set<MatchAnalysis['fitVerdict']>([
      'Strong Fit',
      'Good Fit',
      'Moderate Fit',
      'Partial Fit',
    ]);
    const fitVerdict =
      parsed.fitVerdict && allowedVerdicts.has(parsed.fitVerdict)
        ? parsed.fitVerdict
        : matchScore >= 80
          ? 'Strong Fit'
          : matchScore >= 65
            ? 'Good Fit'
            : matchScore >= 45
              ? 'Moderate Fit'
              : 'Partial Fit';

    const emailSubject = String(parsed.emailSubject ?? '').trim();
    const emailBody = String(parsed.emailBody ?? '').trim();

    if (!emailSubject || !emailBody) {
      throw new HttpError(502, 'Gemini did not return a complete email subject and body.');
    }

    return {
      matchScore,
      matchAnalysis: {
        fitVerdict,
        matchSummary: String(parsed.matchSummary ?? '').trim(),
        matchedSkills: sanitizeStringArray(parsed.matchedSkills),
        missingSkills: sanitizeStringArray(parsed.missingSkills),
        verifiedHighlightsUsed: sanitizeStringArray(parsed.verifiedHighlightsUsed),
      },
      emailSubject,
      emailBody,
      aiModel: model,
    };
  } catch (err) {
    throw mapGeminiError(err);
  }
}
