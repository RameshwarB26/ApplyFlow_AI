# ApplyFlow AI

**AI-Powered Job Application Automation Platform**

[![Frontend](https://img.shields.io/badge/Frontend-Next.js%2015%20%2B%20React%2019-000000?logo=next.js)](frontend/)
[![Backend](https://img.shields.io/badge/Backend-Node.js%20%2B%20Express%20%2B%20TypeScript-339933?logo=node.js)](backend/)
[![Database](https://img.shields.io/badge/Database-MySQL%208.0-4479A1?logo=mysql)](backend/src/db/schema.sql)
[![AI](https://img.shields.io/badge/AI-Google%20Gemini-886FBF?logo=google)](backend/src/services/gemini.service.ts)
[![Email](https://img.shields.io/badge/Email-Gmail%20API%20%2B%20OAuth%202.0-EA4335?logo=gmail)](backend/src/services/gmail.service.ts)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript)](frontend/tsconfig.json)

ApplyFlow AI is a locally running, full-stack application that helps you manage job applications end to end: add or bulk-import jobs, upload multiple PDF resumes, analyze resumes with Google Gemini, generate personalized application emails, review every draft before it is sent, and track applications through a dashboard — all backed by MySQL.

The core design principle is a strict **Review & Send** workflow: **no email is ever sent without explicit individual approval**. There is no automatic sending.

## Key Features

- **Manual job entry** — add a job with company, role, HR contact, description, URL, location, and notes.
- **CSV/XLSX bulk job import** — preview-then-execute import with per-row validation and duplicate detection.
- **Multiple PDF resume management** — upload up to 5 MB PDFs, extract text, and set an active resume.
- **Job preferences** — save target roles, skills, experience, locations, and experience level to guide matching.
- **AI-powered resume analysis** — Gemini extracts a structured resume profile once and caches it in MySQL.
- **AI job matching** — each draft includes a match score and structured match analysis.
- **Personalized email generation** — Gemini writes the subject and body tailored to each job and resume.
- **Gmail OAuth 2.0 integration** — connect your own Gmail account via OAuth in Settings.
- **Resume PDF attachment** — the active resume PDF is attached to every sent email.
- **Draft review workflow** — edit subject/body, regenerate, approve, or reject each draft individually.
- **Batch operations** — queue all undrafted jobs for generation; approve and send approved drafts in batches.
- **Background draft-generation queue** — a persisted MySQL-backed queue with a built-in worker.
- **Rate-limit handling** — HTTP 429/503 responses from Gemini are retried with backoff; rate-limited jobs are deferred in the queue instead of failing.
- **Resume-analysis caching** — the Gemini-generated resume profile is stored in MySQL and reused across drafts.
- **Duplicate prevention** — normalized company/role/email/URL checks prevent duplicate jobs, duplicate drafts, and repeat sends.
- **Application history & dashboard analytics** — paginated history with status filters, search, and summary statistics.

## Technology Stack

| Layer | Technology |
|---|---|
| **Frontend** | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, `lucide-react` icons |
| **Backend** | Node.js, Express 4, TypeScript, `tsx` (dev runner), `mysql2/promise`, `multer` |
| **Database** | MySQL 8.0 (utf8mb4) |
| **AI** | Google Gemini API via `@google/genai` (`gemini-2.5-flash` by default) |
| **Email** | Gmail API via `googleapis` with OAuth 2.0 |
| **Auth** | Google OAuth 2.0 for Gmail; CSRF `state` tokens stored in MySQL (`oauth_states` table) |
| **Integrations** | PDF text extraction (`pdf-parse`), CSV/XLSX parsing (`xlsx`) |

## System Architecture

```
┌─────────────────────┐        HTTP/JSON         ┌──────────────────────────────┐
│   Next.js Frontend  │  NEXT_PUBLIC_API_URL    │      Express Backend         │
│  (localhost:3000)   │ ──────────────────────► │      (localhost:5000)        │
│  Dashboard, Jobs,   │ ◄────────────────────── │  REST API under /api/*       │
│  Resumes, Review,   │                         │  Draft queue worker          │
│  History, Settings  │                         └───────┬──────────┬───────────┘
└─────────────────────┘                                 │          │
                                                        │          │
                     ┌──────────────────────────────────┘          │
                     ▼                                             ▼
        ┌────────────────────────┐                    ┌────────────────────────┐
        │  Google Gemini API     │                    │       MySQL 8.0        │
        │  Resume analysis,      │                    │  jobs, resumes,        │
        │  match scoring,        │                    │  applications,         │
        │  email draft generation│                    │  preferences, queue,   │
        └────────────────────────┘                    │  oauth_connections     │
                                                    └───────────┬────────────┘
                                                                │
                     ┌──────────────────────────────────────────┘
                     ▼
        ┌────────────────────────┐
        │  Gmail API (OAuth 2.0) │  send-only scope: gmail.send
        │  messages.send         │  tokens stored encrypted in MySQL
        └────────────────────────┘
```

- The **frontend** is a pure API client (`frontend/src/lib/api.ts`) — it holds no business logic and talks only to the backend over REST.
- The **backend** owns all persistence, validation, AI calls, and Gmail delivery. Resume files are stored locally under `backend/uploads/` (git-ignored).
- The **draft queue worker** starts with the backend server and processes one Gemini request per job with pacing, retry/backoff, and persisted queue state in the `draft_generation_queue` table.
- **OAuth tokens** are exchanged via `/api/auth/google/callback`, stored in `oauth_connections`, and encrypted at rest when `TOKEN_ENCRYPTION_KEY` is set.

## Application Workflow

1. **Add or import jobs** — manually via *Add Job*, or in bulk via CSV/XLSX upload with a preview step.
2. **Upload resumes** — add one or more PDF resumes in *Resumes* and mark one as active.
3. **Set preferences** — optionally configure target roles, skills, experience, and locations.
4. **AI analysis** — the first draft for a resume triggers a Gemini analysis; the resulting profile is cached in MySQL.
5. **Generate drafts** — generate a single draft or enqueue every undrafted job. Each run produces a match score, match analysis, subject, and body.
6. **Review and approve** — open *Email Review Queue*, edit or regenerate drafts, then approve them individually or in batch.
7. **Send through Gmail** — connect Gmail in *Settings*, then send approved drafts one at a time or as a confirmed batch. The resume PDF is attached.
8. **Track applications** — every state transition (`pending_review → approved → sending → sent / failed / rejected`) is recorded in *Application History* and reflected on the dashboard.

## Project Structure

```
AI_Tool/
├── backend/                     # Express REST API (TypeScript)
│   ├── src/
│   │   ├── app.ts               # Express app: CORS, JSON, route mounting, error handling
│   │   ├── server.ts            # Entry point: DB check, draft queue worker, listen
│   │   ├── config/
│   │   │   ├── db.ts            # mysql2 connection pool
│   │   │   └── env.ts           # Typed environment configuration
│   │   ├── db/
│   │   │   ├── schema.sql       # Base schema (resumes, job_preferences, jobs, applications)
│   │   │   ├── init.ts          # Fresh setup: schema + migrations
│   │   │   ├── migrate.ts       # Idempotent versioned migrations
│   │   │   └── migrations/      # 001_phase2, 002_phase3_to_7 SQL files
│   │   ├── routes/              # auth, dashboard, health, jobs, preferences, resumes, applications
│   │   ├── services/            # gemini, gmail, jobs, bulkImport, applications,
│   │   │                       # draftQueue, dashboard, preferences, resume
│   │   ├── utils/               # httpError, tokenCrypto, validation
│   │   └── types/index.ts       # Shared backend types
│   ├── tests/                   # Node test runner tests for applications service
│   ├── .env.example
│   └── package.json
├── frontend/                    # Next.js App Router frontend (TypeScript + Tailwind)
│   ├── src/
│   │   ├── app/                 # Pages: /, /add-job, /bulk-import, /resumes,
│   │   │                       # /preferences, /review-queue, /history, /settings
│   │   ├── components/          # layout (AppShell, nav), dashboard widgets, ui primitives
│   │   ├── lib/api.ts           # Typed fetch client for the backend API
│   │   └── types/index.ts       # Shared frontend types
│   ├── .env.example
│   └── package.json
├── .gitignore
└── README.md
```

## Prerequisites

| Requirement | Version / Notes |
|---|---|
| Node.js | **20.x or later** recommended (Next.js 15 requires Node ≥ 18.18; the project uses `@types/node` ^20 and modern TS syntax). Node 20 LTS is the safest choice. |
| npm | Bundled with Node.js (`npm --version` ≥ 10 recommended) |
| MySQL | **MySQL 8.0+** — required for JSON columns, generated prefix indexes, and `utf8mb4`. |
| Google Cloud project | Required for both Gemini API key and Gmail OAuth credentials (free tier available for both, subject to quotas). |
| OS | Developed on Windows; all commands below are Windows-friendly (PowerShell/Git Bash compatible). |

## Installation and Local Setup

### 1. Clone the repository

```powershell
git clone https://github.com/RameshwarB26/ApplyFlow_AI.git
cd ApplyFlow_AI
```

### 2. Install backend dependencies

```powershell
cd backend
npm install
```

### 3. Install frontend dependencies

```powershell
cd ..\frontend
npm install
```

### 4. Configure environment files

**Backend** — copy the example and fill in your credentials:

```powershell
cd ..\backend
copy .env.example .env
```

**Frontend** — point the app at your local backend:

```powershell
cd ..\frontend
copy .env.example .env.local
```

See [Environment Configuration](#environment-configuration) for what every variable does and how to obtain each credential.

### 5. Create the MySQL database and initialize the schema

Make sure MySQL 8.0 is running locally (default port `3306`). Then, from `backend/`:

```powershell
npm run db:init
```

This creates the database named in `DB_NAME` (default `job_automation_db`), applies `schema.sql`, and runs all versioned migrations. For an existing database that only needs new migrations:

```powershell
npm run db:migrate
```

> **Tip:** If your MySQL user is not `root`, update `DB_USER` / `DB_PASSWORD` in `backend/.env` first. The `db:init` script needs `CREATE DATABASE` privileges.

### 6. Start the backend

```powershell
cd backend
npm run dev
```

The API listens on **http://localhost:5000** (or the port in `PORT`). Health check: `http://localhost:5000/api/health`.

### 7. Start the frontend (in a second terminal)

```powershell
cd frontend
npm run dev
```

The app opens at **http://localhost:3000**.

## Environment Configuration

### Backend — `backend/.env`

Copy from `backend/.env.example`. Every variable:

| Variable | Required | Purpose |
|---|---|---|
| `PORT` | No (default `5000`) | Port the Express API listens on. |
| `NODE_ENV` | No (default `development`) | Runtime environment label. |
| `CORS_ORIGIN` | No (default `http://localhost:3000`) | Allowed frontend origin for CORS; also used as the post-OAuth redirect target for Settings. |
| `DB_HOST` | Yes | MySQL host (default `127.0.0.1`). |
| `DB_PORT` | Yes | MySQL port (default `3306`). |
| `DB_USER` | Yes | MySQL username. |
| `DB_PASSWORD` | Yes | MySQL password. |
| `DB_NAME` | Yes | Database name (default `job_automation_db`). |
| `AI_PROVIDER` | No (default `gemini`) | AI provider selector; only `gemini` is implemented. |
| `GEMINI_API_KEY` | Yes (for AI features) | Google Gemini API key. |
| `GEMINI_MODEL` | No (default `gemini-2.5-flash`) | Gemini model used for resume analysis, matching, and email drafting. The configured model is never silently swapped. |
| `GOOGLE_CLIENT_ID` | Yes (for Gmail) | OAuth 2.0 client ID from Google Cloud. |
| `GOOGLE_CLIENT_SECRET` | Yes (for Gmail) | OAuth 2.0 client secret. |
| `GOOGLE_REDIRECT_URI` | Yes (for Gmail) | Must exactly match the redirect URI registered in Google Cloud. Default: `http://localhost:5000/api/auth/google/callback`. |
| `TOKEN_ENCRYPTION_KEY` | Strongly recommended | Passphrase used to AES-256-GCM encrypt stored Gmail OAuth tokens at rest (via scrypt key derivation). **If unset, tokens are stored with a `plain:` prefix — readable in the database.** Never commit a real value. |

### Frontend — `frontend/.env.local`

| Variable | Required | Purpose |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | Yes | Base URL of the backend API. Default `http://localhost:5000`. Must match the backend `PORT`. |

### Obtaining a Gemini API key

1. Go to [Google AI Studio](https://aistudio.google.com/) and sign in with a Google account.
2. Click **Get API key** → **Create API key** (a Google Cloud project is created/selected automatically).
3. Copy the key into `GEMINI_API_KEY` in `backend/.env`.

### Setting up Google Cloud / Gmail OAuth 2.0

1. Go to [Google Cloud Console](https://console.cloud.google.com/) and create (or select) a project.
2. **Enable the Gmail API**: *APIs & Services → Library → search "Gmail API" → Enable*.
3. **Configure the OAuth consent screen**: *APIs & Services → OAuth consent screen*. For local use you can keep it in **Testing** mode and add your own Google account as a test user.
4. **Create OAuth credentials**: *APIs & Services → Credentials → Create Credentials → OAuth client ID*.
   - Application type: **Web application**.
   - Authorized redirect URI: `http://localhost:5000/api/auth/google/callback` (must match `GOOGLE_REDIRECT_URI` exactly).
5. Copy the **Client ID** and **Client secret** into `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.
6. The app requests only the **`gmail.send`** scope (plus `userinfo.email` to display the connected address). Access tokens are refreshed automatically; refresh tokens are stored encrypted when `TOKEN_ENCRYPTION_KEY` is set.

> You must supply your own Gemini and Google credentials — none are included in the repository.

## Database Setup

The schema lives in `backend/src/db/schema.sql`; all later changes are versioned migrations applied by `backend/src/db/migrate.ts` and tracked in the `schema_migrations` table.

| Table | Purpose |
|---|---|
| `resumes` | Uploaded PDF metadata, extracted text, SHA-256, cached AI `profile_json`, active flag |
| `job_preferences` | Saved preference profiles (roles, skills, experience, locations) |
| `jobs` | Job listings with normalized fields for duplicate detection |
| `applications` | Drafts and send records: status, match score/analysis, AI model, Gmail message/thread IDs, errors |
| `draft_generation_queue` | Persisted background queue for AI draft generation |
| `oauth_connections` | Encrypted Gmail OAuth tokens and granted scope |
| `oauth_states` | Short-lived CSRF state tokens for the OAuth flow |
| `schema_migrations` | Applied migration versions |

**Commands** (run from `backend/`):

```powershell
npm run db:init       # create DB + base schema + all migrations (fresh setup)
npm run db:migrate    # apply pending migrations to an existing database
```

The MySQL user needs `CREATE`, `ALTER`, `INSERT`, `SELECT`, `UPDATE`, `DELETE`, and `INDEX` privileges on the target database.

## Security and Privacy

- **Local-first**: all data — jobs, resumes, drafts, preferences, OAuth tokens — lives in your local MySQL database and `backend/uploads/`. Nothing is sent anywhere except calls you trigger to Gemini and Gmail.
- **Secrets**: all credentials live in `backend/.env`, which is git-ignored (`.env`, `.env.*`, `!.env.example` rules in `.gitignore`).
- **OAuth tokens**: stored in `oauth_connections` encrypted with AES-256-GCM when `TOKEN_ENCRYPTION_KEY` is set. If the key is unset, tokens are stored in plaintext-prefixed form — set the key in any real deployment.
- **OAuth CSRF protection**: the callback flow uses single-use `state` tokens that expire after 15 minutes.
- **Resumes are personal data**: uploaded PDFs and their extracted text stay on your machine. Do not commit resume files, `.env` files, or anything under `backend/uploads/` / `backend/storage/` — all are git-ignored.
- **Scope minimization**: Gmail integration requests only `gmail.send` and `userinfo.email` — it cannot read your mail.

> Never commit real API keys, OAuth secrets, or personal resumes to the repository.

## Usage Guide

1. **Connect Gmail** (recommended first): open **Settings** → connect Gmail via Google OAuth. You can also generate drafts before connecting.
2. **Add resumes**: go to **Resumes** → upload a PDF → set it as active. The first AI analysis runs automatically and is cached.
3. **Set preferences** (optional): configure target roles, skills, experience, and locations on the **Preferences** page.
4. **Add jobs**: use **Add Job** for a single entry, or **Bulk Import** to upload a CSV/XLSX file (preview first, then execute).
5. **Generate drafts**: open **Email Review Queue** → generate one draft per job, or queue all undrafted jobs. Watch queue progress in the queue panel.
6. **Review**: use **Review Next** or open a draft to edit the subject/body, regenerate it, or change the resume.
7. **Approve**: approve drafts individually or select reviewed drafts and approve them in a batch.
8. **Send**: send an approved draft individually, or select approved drafts and use **Send Approved Selected** — batch sending is sequential and asks for final confirmation listing every recipient.
9. **Track**: review statuses and analytics on the **Dashboard** and full history on **Application History**.

Bulk import expects these CSV/XLSX columns (a sample template is available from the bulk import page):

```
company_name,hr_name,hr_email,job_role,job_description,job_url,location,notes
```

## Email Approval and Safety

> **Every email requires explicit user approval before it is sent.**

- Drafts are created in `pending_review` status. Only drafts you explicitly **approve** move to `approved`.
- Sending is always a separate, deliberate action — individually or via a batch that requires a final confirmation dialog listing every recipient.
- Drafts with missing recipients, invalid PDF attachments, or failed generation cannot be approved.
- Duplicate sends are prevented: an application already in `sending`/`sent` state cannot be sent again.
- If Gmail delivery fails, the approved draft is preserved and the error is recorded on the application record.

## Troubleshooting

| Problem | Likely cause / fix |
|---|---|
| Backend warns "MySQL not connected" on start | MySQL isn't running, or `DB_HOST`/`DB_PORT`/`DB_USER`/`DB_PASSWORD`/`DB_NAME` in `backend/.env` are wrong. Run `npm run db:init` after fixing. |
| `npm run db:init` fails with access denied | The MySQL user lacks `CREATE DATABASE` privileges — grant them or use a privileged user for setup. |
| Gemini draft generation fails with "API key not configured" | `GEMINI_API_KEY` is empty in `backend/.env`; restart the backend after editing `.env`. |
| Gemini returns 429 / drafts stuck "deferred" | You hit Gemini rate limits. The queue retries automatically with backoff (up to 6 attempts); reduce batch size or wait and let the worker continue. |
| "Gmail API rate limit or daily sending quota" | Gmail sending quotas apply per Google account. Wait and retry; approved drafts are preserved. |
| "Gmail account was not granted send permission" | The OAuth grant is missing `gmail.send`. Go to **Settings** and click **Reconnect** Gmail, approving all requested scopes. |
| OAuth callback error "Invalid or expired OAuth state" | The connect link expired (states last 15 minutes) or was opened twice. Start the connect flow again from Settings. |
| OAuth redirect URI mismatch in Google Cloud | `GOOGLE_REDIRECT_URI` must match the Authorized redirect URI character-for-character, including `http://localhost:5000/api/auth/google/callback`. |
| Frontend can't reach the API (network errors) | Check `NEXT_PUBLIC_API_URL` in `frontend/.env.local` matches the backend `PORT`, and that `CORS_ORIGIN` in `backend/.env` matches the frontend URL. Restart both dev servers after `.env` changes. |
| Resume upload rejected | Only PDF files up to 5 MB are accepted. |
| `TOKEN_ENCRYPTION_KEY is required to decrypt` | Tokens were encrypted with a key that is no longer set. Restore the same key, or disconnect and reconnect Gmail. |
| Port already in use | Change `PORT` (backend) or the `-p` flag / `PORT` env (frontend), and update `CORS_ORIGIN`, `NEXT_PUBLIC_API_URL`, and `GOOGLE_REDIRECT_URI` consistently. |

## Limitations and Cost

- **Gemini API**: usage is subject to Google AI Studio / Gemini API quotas and pricing, which change over time. The free tier has strict rate limits — bulk draft generation may be throttled (429) and deferred by the queue. Review [Google's Gemini pricing](https://ai.google.dev/pricing) for current terms. No unlimited free usage is promised.
- **Gmail API**: sending is subject to your Google account's Gmail sending limits and Gmail API quotas. Batch sends are sequential and paced by design.
- **Local only**: the app is designed to run on your machine (`localhost`). It is not a hosted/multi-tenant service and has no user authentication beyond your local access.
- **Single-user data model**: there is one set of resumes, preferences, and one Gmail connection per installation.
- Resume files are stored unencrypted on disk under `backend/uploads/`.

## Contributing

Contributions are welcome. Please:

1. Fork the repository and create a feature branch.
2. Keep changes consistent with the existing TypeScript/Express + Next.js conventions.
3. Run `npm run typecheck` and `npm run build` in both `backend/` and `frontend/` before submitting.
4. Backend tests: `cd backend && npm test`.
5. Never commit `.env` files, credentials, tokens, or personal resume files.
6. Open a pull request describing the change and why.

## License

This repository currently has **no declared open-source license**. All rights are reserved by the author unless a license file is added later. If you wish to reuse this code, please contact the maintainer or wait for an explicit license.

## Disclaimer

ApplyFlow AI is an independently developed project and is not affiliated with, endorsed by, or sponsored by Google, Gemini, Gmail, or any job board or employer. Use it responsibly: respect recipient privacy, applicable anti-spam laws (e.g., CAN-SPAM, GDPR), and each employer's application channel policies. You are solely responsible for the emails you send.

---

<p align="center">Built with Next.js, Express, MySQL, Google Gemini, and the Gmail API.</p>
