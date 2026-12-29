# ApplyFlow AI — Personal Job Application Automation Tool

AI-powered job application assistant built with a strict **Review & Send** workflow so no email is ever sent without explicit individual approval.

## Tech Stack
- **Frontend**: Next.js (App Router) + TypeScript + Tailwind CSS
- **Backend**: Node.js + Express + TypeScript
- **Database**: MySQL (`mysql2/promise`)
- **AI**: Google Gemini API (`@google/genai`)
- **Email**: Gmail API + Google OAuth 2.0 (`googleapis`)

## Project Structure
- `frontend/` — Next.js dashboard, resume manager, preferences, job entry, bulk CSV/XLSX import, email review queue, history, and settings
- `backend/` — Express REST API, MySQL connection pool, versioned migrations, Gemini AI service, and Gmail OAuth 2.0 integration

## Setup

### 1. Environment Configuration
1. Copy `backend/.env.example` to `backend/.env` and configure:
   - MySQL: `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`
   - Gemini AI: `GEMINI_API_KEY` and `GEMINI_MODEL` (e.g. `gemini-2.5-flash`)
   - Gmail OAuth 2.0 (free Google Cloud OAuth Web Client): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI=http://localhost:5000/api/auth/google/callback`
   - Optional: `TOKEN_ENCRYPTION_KEY` to encrypt stored OAuth tokens at rest
2. Copy `frontend/.env.example` to `frontend/.env.local` (`NEXT_PUBLIC_API_URL=http://localhost:5000`).

### 2. Database Setup & Migrations
```bash
cd backend
npm install
npm run db:init      # fresh setup (base schema + migrations)
npm run db:migrate   # apply migrations to an existing database
```

### 3. Running the Application
Backend (`http://localhost:5000`):
```bash
cd backend
npm run dev
```

Frontend (`http://localhost:3000`):
```bash
cd frontend
npm install
npm run dev
```

### 4. Daily workflow
1. Upload a PDF resume and set it as default. The first analysis is cached; later drafts reuse that profile.
2. Add jobs manually or import a CSV/XLSX file.
3. On **Email Review Queue**, generate one draft or queue every undrafted job. The backend processes one Gemini request per job, retries HTTP 429/503 with backoff, and keeps rate-limited jobs in MySQL until they can run. The configured `GEMINI_MODEL` is never swapped for another model.
4. Use **Review Next** to move through pending drafts, or select reviewed, eligible drafts and approve them individually in a batch. Missing recipients, invalid PDF attachments, and unsuccessful generations cannot be approved.
5. Connect your own Gmail account in **Settings**. Send an approved draft individually, or select approved drafts and use **Send Approved Selected**. Batch sending is sequential and requires one final confirmation listing every recipient. Each result is tracked separately in **Application History**.

Credentials stay in `backend/.env` and encrypted OAuth rows. Do not commit `.env`, token files, or `backend/storage/`.
