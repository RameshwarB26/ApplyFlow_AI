import mysql, { Connection, RowDataPacket } from 'mysql2/promise';
import { env } from '../config/env';

interface CountResult extends RowDataPacket {
  cnt: number;
}

async function columnExists(
  connection: Connection,
  database: string,
  table: string,
  column: string
): Promise<boolean> {
  const [rows] = await connection.query<CountResult[]>(
    `SELECT COUNT(*) AS cnt
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [database, table, column]
  );
  return Number(rows[0]?.cnt ?? 0) > 0;
}

async function indexExists(
  connection: Connection,
  database: string,
  table: string,
  indexName: string
): Promise<boolean> {
  const [rows] = await connection.query<CountResult[]>(
    `SELECT COUNT(*) AS cnt
     FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [database, table, indexName]
  );
  return Number(rows[0]?.cnt ?? 0) > 0;
}

async function addColumnIfMissing(
  connection: Connection,
  database: string,
  table: string,
  column: string,
  definitionSql: string
): Promise<void> {
  if (!(await columnExists(connection, database, table, column))) {
    await connection.query(`ALTER TABLE \`${table}\` ADD COLUMN ${definitionSql}`);
  }
}

async function addIndexIfMissing(
  connection: Connection,
  database: string,
  table: string,
  indexName: string,
  indexColumnsSql: string
): Promise<void> {
  if (!(await indexExists(connection, database, table, indexName))) {
    await connection.query(`CREATE INDEX \`${indexName}\` ON \`${table}\` (${indexColumnsSql})`);
  }
}

async function applyPhase2Migration(connection: Connection, database: string): Promise<void> {
  // 1. Resumes
  await addColumnIfMissing(
    connection,
    database,
    'resumes',
    'stored_filename',
    'stored_filename VARCHAR(255) NULL AFTER filename'
  );
  await addColumnIfMissing(
    connection,
    database,
    'resumes',
    'mime_type',
    "mime_type VARCHAR(100) NOT NULL DEFAULT 'application/pdf' AFTER stored_filename"
  );
  await addIndexIfMissing(connection, database, 'resumes', 'idx_resumes_is_active', 'is_active');

  // 2. Job Preferences
  await addColumnIfMissing(
    connection,
    database,
    'job_preferences',
    'title',
    "title VARCHAR(150) NOT NULL DEFAULT 'Default Preference' AFTER id"
  );
  await addColumnIfMissing(
    connection,
    database,
    'job_preferences',
    'experience_level',
    'experience_level VARCHAR(100) NULL AFTER experience_years'
  );
  await addColumnIfMissing(
    connection,
    database,
    'job_preferences',
    'created_at',
    'created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER preferred_locations'
  );

  // 3. Jobs
  await addColumnIfMissing(
    connection,
    database,
    'jobs',
    'hr_name',
    'hr_name VARCHAR(255) NULL AFTER company_name'
  );
  await addColumnIfMissing(
    connection,
    database,
    'jobs',
    'job_url',
    'job_url VARCHAR(1000) NULL AFTER job_description'
  );
  await addColumnIfMissing(
    connection,
    database,
    'jobs',
    'location',
    'location VARCHAR(255) NULL AFTER job_url'
  );
  await addColumnIfMissing(
    connection,
    database,
    'jobs',
    'notes',
    'notes TEXT NULL AFTER location'
  );
  await addColumnIfMissing(
    connection,
    database,
    'jobs',
    'normalized_company',
    "normalized_company VARCHAR(255) NOT NULL DEFAULT '' AFTER source"
  );
  await addColumnIfMissing(
    connection,
    database,
    'jobs',
    'normalized_role',
    "normalized_role VARCHAR(255) NOT NULL DEFAULT '' AFTER normalized_company"
  );
  await addColumnIfMissing(
    connection,
    database,
    'jobs',
    'normalized_hr_email',
    "normalized_hr_email VARCHAR(320) NOT NULL DEFAULT '' AFTER normalized_role"
  );
  await addColumnIfMissing(
    connection,
    database,
    'jobs',
    'normalized_job_url',
    'normalized_job_url VARCHAR(1000) NULL AFTER normalized_hr_email'
  );
  await addColumnIfMissing(
    connection,
    database,
    'jobs',
    'updated_at',
    'updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at'
  );

  // Backfill normalized columns for any pre-existing records
  await connection.query(`
    UPDATE jobs
    SET
      normalized_company = LOWER(TRIM(company_name)),
      normalized_role = LOWER(TRIM(role_title)),
      normalized_hr_email = LOWER(TRIM(hr_email)),
      normalized_job_url = NULLIF(LOWER(TRIM(job_url)), '')
    WHERE normalized_company = ''
  `);

  await addIndexIfMissing(
    connection,
    database,
    'jobs',
    'idx_jobs_norm_company_role',
    'normalized_company, normalized_role'
  );
  await addIndexIfMissing(
    connection,
    database,
    'jobs',
    'idx_jobs_norm_hr_email',
    'normalized_hr_email'
  );
  await addIndexIfMissing(
    connection,
    database,
    'jobs',
    'idx_jobs_norm_url',
    'normalized_job_url(255)'
  );
  await addIndexIfMissing(connection, database, 'jobs', 'idx_jobs_source', 'source');
  await addIndexIfMissing(connection, database, 'jobs', 'idx_jobs_created_at', 'created_at');
}

async function constraintExists(
  connection: Connection,
  database: string,
  table: string,
  constraintName: string
): Promise<boolean> {
  const [rows] = await connection.query<CountResult[]>(
    `SELECT COUNT(*) AS cnt
     FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND CONSTRAINT_NAME = ?`,
    [database, table, constraintName]
  );
  return Number(rows[0]?.cnt ?? 0) > 0;
}

async function applyPhase3To7Migration(connection: Connection, database: string): Promise<void> {
  // 1. Resumes AI profile cache columns
  await addColumnIfMissing(
    connection,
    database,
    'resumes',
    'file_sha256',
    'file_sha256 VARCHAR(64) NULL AFTER mime_type'
  );
  await addColumnIfMissing(
    connection,
    database,
    'resumes',
    'profile_json',
    'profile_json JSON NULL AFTER extracted_text'
  );
  await addColumnIfMissing(
    connection,
    database,
    'resumes',
    'profile_model',
    'profile_model VARCHAR(100) NULL AFTER profile_json'
  );
  await addColumnIfMissing(
    connection,
    database,
    'resumes',
    'profile_analyzed_at',
    'profile_analyzed_at TIMESTAMP NULL AFTER profile_model'
  );

  // 2. Applications AI match, Review & Send timestamps, and Gmail delivery metadata
  await addColumnIfMissing(
    connection,
    database,
    'applications',
    'preference_id',
    'preference_id INT NULL AFTER resume_id'
  );
  await addColumnIfMissing(
    connection,
    database,
    'applications',
    'match_score',
    'match_score TINYINT UNSIGNED NULL AFTER status'
  );
  await addColumnIfMissing(
    connection,
    database,
    'applications',
    'match_analysis',
    'match_analysis JSON NULL AFTER match_score'
  );
  await addColumnIfMissing(
    connection,
    database,
    'applications',
    'ai_model',
    'ai_model VARCHAR(100) NULL AFTER email_body'
  );
  await addColumnIfMissing(
    connection,
    database,
    'applications',
    'generated_at',
    'generated_at TIMESTAMP NULL AFTER ai_model'
  );
  await addColumnIfMissing(
    connection,
    database,
    'applications',
    'approved_at',
    'approved_at TIMESTAMP NULL AFTER generated_at'
  );
  await addColumnIfMissing(
    connection,
    database,
    'applications',
    'gmail_message_id',
    'gmail_message_id VARCHAR(255) NULL AFTER sent_at'
  );
  await addColumnIfMissing(
    connection,
    database,
    'applications',
    'gmail_thread_id',
    'gmail_thread_id VARCHAR(255) NULL AFTER gmail_message_id'
  );
  await addColumnIfMissing(
    connection,
    database,
    'applications',
    'sent_to_email',
    'sent_to_email VARCHAR(320) NULL AFTER gmail_thread_id'
  );
  await addColumnIfMissing(
    connection,
    database,
    'applications',
    'error_message',
    'error_message TEXT NULL AFTER sent_to_email'
  );

  if (!(await constraintExists(connection, database, 'applications', 'fk_applications_preference'))) {
    await connection.query(`
      ALTER TABLE applications
      ADD CONSTRAINT fk_applications_preference
      FOREIGN KEY (preference_id) REFERENCES job_preferences(id) ON DELETE SET NULL
    `);
  }

  await addIndexIfMissing(
    connection,
    database,
    'applications',
    'idx_applications_job_status',
    'job_id, status'
  );
  await addIndexIfMissing(
    connection,
    database,
    'applications',
    'idx_applications_sent_at',
    'sent_at'
  );

  // 3. OAuth connections & CSRF states
  await connection.query(`
    CREATE TABLE IF NOT EXISTS oauth_connections (
      id INT AUTO_INCREMENT PRIMARY KEY,
      provider VARCHAR(50) NOT NULL UNIQUE,
      email_address VARCHAR(320) NULL,
      access_token TEXT NULL,
      refresh_token TEXT NULL,
      scope TEXT NULL,
      token_expiry TIMESTAMP NULL,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);

  await connection.query(`
    CREATE TABLE IF NOT EXISTS oauth_states (
      state_token VARCHAR(128) PRIMARY KEY,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);
}

async function applyDraftQueueMigration(connection: Connection): Promise<void> {
  await connection.query(`
    CREATE TABLE IF NOT EXISTS draft_generation_queue (
      id INT AUTO_INCREMENT PRIMARY KEY,
      job_id INT NOT NULL,
      resume_id INT NULL,
      preference_id INT NULL,
      status ENUM('queued', 'processing', 'completed', 'deferred', 'failed') NOT NULL DEFAULT 'queued',
      attempts INT NOT NULL DEFAULT 0,
      last_error TEXT NULL,
      available_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_draft_queue_job (job_id),
      KEY idx_draft_queue_ready (status, available_at),
      CONSTRAINT fk_draft_queue_job FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
    )
  `);
}

async function applySendingStatusMigration(connection: Connection): Promise<void> {
  await connection.query(`
    ALTER TABLE applications
    MODIFY COLUMN status ENUM('pending_review', 'approved', 'sending', 'sent', 'rejected', 'failed')
    NOT NULL DEFAULT 'pending_review'
  `);
}

export async function runMigrations(): Promise<void> {
  const connection = await mysql.createConnection({
    host: env.db.host,
    port: env.db.port,
    user: env.db.user,
    password: env.db.password,
    database: env.db.database,
  });

  try {
    await connection.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id INT AUTO_INCREMENT PRIMARY KEY,
        version VARCHAR(100) NOT NULL UNIQUE,
        description VARCHAR(255) NOT NULL,
        applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    const migrations: Array<{
      version: string;
      description: string;
      run: (conn: Connection, db: string) => Promise<void>;
    }> = [
      {
        version: '001_phase2_schema',
        description: 'Add Phase 2 columns and indexes for resumes, job_preferences, and jobs',
        run: applyPhase2Migration,
      },
      {
        version: '002_phase3_to_7_schema',
        description:
          'Add AI resume profile cache, application match/Gmail tracking, and OAuth token tables',
        run: applyPhase3To7Migration,
      },
      {
        version: '003_draft_generation_queue',
        description: 'Persist the controlled AI draft generation queue',
        run: applyDraftQueueMigration,
      },
      {
        version: '004_application_sending_status',
        description: 'Track emails while Gmail delivery is in progress',
        run: applySendingStatusMigration,
      },
    ];

    for (const migration of migrations) {
      const [existing] = await connection.query<CountResult[]>(
        'SELECT COUNT(*) AS cnt FROM schema_migrations WHERE version = ?',
        [migration.version]
      );

      if (Number(existing[0]?.cnt ?? 0) > 0) {
        console.log(`Migration ${migration.version} already applied; skipping.`);
        continue;
      }

      console.log(`Applying migration ${migration.version}...`);
      await migration.run(connection, env.db.database);
      await connection.query(
        'INSERT INTO schema_migrations (version, description) VALUES (?, ?)',
        [migration.version, migration.description]
      );
      console.log(`Migration ${migration.version} applied successfully.`);
    }
  } finally {
    await connection.end();
  }
}

if (require.main === module) {
  runMigrations().catch((err) => {
    console.error('Migration failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
