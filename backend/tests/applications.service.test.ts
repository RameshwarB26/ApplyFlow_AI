import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { PoolConnection } from 'mysql2/promise';
import { pool } from '../src/config/db';
import {
  approveApplicationDraft,
  approveApplicationDrafts,
  sendApprovedApplication,
  sendApprovedApplications,
} from '../src/services/applications.service';

const originalQuery = pool.query;
const originalGetConnection = pool.getConnection;
const resumeDirectory = path.resolve(__dirname, '../storage/resumes');
const createdResumeFiles: string[] = [];

type TestApplicationRow = Record<string, unknown>;

function applicationRow(
  id: number,
  status: string,
  overrides: Partial<TestApplicationRow> = {}
): TestApplicationRow {
  const now = new Date();
  return {
    id,
    job_id: id,
    resume_id: 1,
    resume_filename: 'candidate.pdf',
    preference_id: null,
    company_name: `Company ${id}`,
    hr_name: null,
    hr_email: `hr${id}@example.com`,
    role_title: `Role ${id}`,
    job_url: null,
    location: null,
    source: 'manual',
    normalized_company: `company ${id}`,
    normalized_role: `role ${id}`,
    normalized_hr_email: `hr${id}@example.com`,
    normalized_job_url: null,
    status,
    match_score: 80,
    match_analysis: null,
    email_subject: `Application for Role ${id}`,
    email_body: 'Please consider my application.',
    ai_model: 'test-model',
    generated_at: now,
    approved_at: status === 'approved' ? now : null,
    sent_at: null,
    gmail_message_id: null,
    gmail_thread_id: null,
    sent_to_email: null,
    error_message: null,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

async function createResumeFile(valid: boolean): Promise<{ filename: string; size: number }> {
  await fs.mkdir(resumeDirectory, { recursive: true });
  const filename = `${randomUUID()}.pdf`;
  const content = valid
    ? Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(110, 0x20), Buffer.from('\n%%EOF')])
    : Buffer.from('not a PDF file');
  await fs.writeFile(path.join(resumeDirectory, filename), content, { flag: 'wx' });
  createdResumeFiles.push(filename);
  return { filename, size: content.length };
}

function stubDatabase(
  rows: Map<number, TestApplicationRow>,
  storedFilename: string,
  fileSize: number,
  duplicateRows: TestApplicationRow[] = []
): void {
  const query = async (sql: string, rawValues?: unknown[]) => {
    const values = Array.isArray(rawValues) ? rawValues : [];

    if (sql.includes('FROM applications a') && sql.includes('WHERE a.id = ?')) {
      const row = rows.get(Number(values[0]));
      return [row ? [{ ...row }] : [], []];
    }

    if (sql.includes('FROM resumes WHERE id = ?')) {
      return [
        [
          {
            id: Number(values[0]),
            filename: 'candidate.pdf',
            stored_filename: storedFilename,
            file_size: fileSize,
          },
        ],
        [],
      ];
    }

    if (sql.includes('SELECT a.id, a.job_id, a.sent_at')) {
      return [duplicateRows.map((row) => ({ ...row })), []];
    }

    if (sql.startsWith('UPDATE applications')) {
      const status = ['pending_review', 'approved', 'sending', 'sent', 'failed'].find((value) =>
        sql.includes(`SET status = '${value}'`)
      );
      const id =
        status === 'sent'
          ? Number(values[3])
          : status === 'failed'
            ? Number(values[1])
            : Number(values[0]);
      const row = rows.get(id);
      if (row && status) {
        row.status = status;
        if (status === 'approved') row.approved_at = new Date();
        if (status === 'sent') {
          row.sent_at = new Date();
          row.gmail_message_id = values[0];
          row.gmail_thread_id = values[1];
          row.sent_to_email = values[2];
        }
        if (status === 'failed') row.error_message = values[0];
      }
      return [{ affectedRows: row ? 1 : 0 }, []];
    }

    throw new Error(`Unexpected SQL in test: ${sql}`);
  };

  const connection = {
    beginTransaction: async () => undefined,
    query,
    commit: async () => undefined,
    rollback: async () => undefined,
    release: () => undefined,
  };

  Reflect.set(pool, 'query', query);
  Reflect.set(pool, 'getConnection', async () => connection as PoolConnection);
}

afterEach(async () => {
  Reflect.set(pool, 'query', originalQuery);
  Reflect.set(pool, 'getConnection', originalGetConnection);
  await Promise.all(
    createdResumeFiles.splice(0).map((filename) =>
      fs.unlink(path.join(resumeDirectory, filename))
    )
  );
});

test('individual approval records approval only for a generated draft with a valid PDF', async () => {
  const resume = await createResumeFile(true);
  const rows = new Map([[1, applicationRow(1, 'pending_review')]]);
  stubDatabase(rows, resume.filename, resume.size);

  const approved = await approveApplicationDraft(1);

  assert.equal(approved.status, 'approved');
  assert.ok(approved.approvedAt);
});

test('individual approval rejects a draft with no valid recipient', async () => {
  const resume = await createResumeFile(true);
  const rows = new Map([
    [1, applicationRow(1, 'pending_review', { hr_email: '' })],
  ]);
  stubDatabase(rows, resume.filename, resume.size);

  await assert.rejects(approveApplicationDraft(1), /valid recipient email/i);
  assert.equal(rows.get(1)?.status, 'pending_review');
});

test('batch approval rejects generation failures and invalid PDF attachments', async () => {
  const resume = await createResumeFile(false);
  const rows = new Map([
    [1, applicationRow(1, 'pending_review', { generated_at: null })],
    [2, applicationRow(2, 'pending_review')],
  ]);
  stubDatabase(rows, resume.filename, resume.size);

  const results = await approveApplicationDrafts([1, 2]);

  assert.equal(results.every((result) => !result.success), true);
  assert.equal(rows.get(1)?.status, 'pending_review');
  assert.equal(rows.get(2)?.status, 'pending_review');
});

test('individual sending uses the injected sender and records sent status', async () => {
  const resume = await createResumeFile(true);
  const rows = new Map([[1, applicationRow(1, 'approved')]]);
  stubDatabase(rows, resume.filename, resume.size);
  let senderCalls = 0;

  const sent = await sendApprovedApplication(1, async () => {
    senderCalls += 1;
    return { messageId: 'message-1', threadId: 'thread-1', fromEmail: 'me@example.com' };
  });

  assert.equal(senderCalls, 1);
  assert.equal(sent.status, 'sent');
  assert.equal(sent.gmailMessageId, 'message-1');
});

test('duplicate prevention blocks sending before the sender is called', async () => {
  const resume = await createResumeFile(true);
  const rows = new Map([[1, applicationRow(1, 'approved')]]);
  const duplicate = applicationRow(1, 'sent', { sent_at: new Date() });
  stubDatabase(rows, resume.filename, resume.size, [duplicate]);
  let senderCalls = 0;

  await assert.rejects(
    sendApprovedApplication(1, async () => {
      senderCalls += 1;
      return { messageId: 'unexpected', threadId: null, fromEmail: 'me@example.com' };
    }),
    /Duplicate-send blocked/
  );
  assert.equal(senderCalls, 0);
});

test('batch approval approves each valid draft and reports invalid recipients separately', async () => {
  const resume = await createResumeFile(true);
  const rows = new Map([
    [1, applicationRow(1, 'pending_review')],
    [2, applicationRow(2, 'pending_review', { hr_email: 'invalid' })],
  ]);
  stubDatabase(rows, resume.filename, resume.size);

  const results = await approveApplicationDrafts([1, 2]);

  assert.deepEqual(
    results.map(({ id, success }) => ({ id, success })),
    [
      { id: 1, success: true },
      { id: 2, success: false },
    ]
  );
  assert.equal(rows.get(1)?.status, 'approved');
  assert.equal(rows.get(2)?.status, 'pending_review');
});

test('batch sending continues after partial failure and does not resend successful records', async () => {
  const resume = await createResumeFile(true);
  const rows = new Map([
    [1, applicationRow(1, 'approved')],
    [2, applicationRow(2, 'approved')],
  ]);
  stubDatabase(rows, resume.filename, resume.size);
  let senderCalls = 0;
  const sender = async ({ toEmail }: { toEmail: string }) => {
    senderCalls += 1;
    if (toEmail.startsWith('hr2')) throw new Error('Simulated Gmail failure');
    return { messageId: 'message-1', threadId: 'thread-1', fromEmail: 'me@example.com' };
  };

  const firstResults = await sendApprovedApplications([1, 2], sender);
  assert.equal(firstResults[0].success, true);
  assert.equal(firstResults[1].success, false);
  assert.equal(rows.get(1)?.status, 'sent');
  assert.equal(rows.get(2)?.status, 'failed');

  const callsAfterFirstBatch = senderCalls;
  const retryResults = await sendApprovedApplications([1, 2], sender);
  assert.equal(retryResults.every((result) => !result.success), true);
  assert.equal(senderCalls, callsAfterFirstBatch);
});
