-- Migration: 002_phase3_to_7_schema
-- Description: Add cached AI resume profiles, AI match analysis & Gmail tracking on applications, and OAuth token/state storage.
-- Note: Executed safely and idempotently via src/db/migrate.ts for MySQL 8.0 compatibility.

ALTER TABLE resumes
  ADD COLUMN file_sha256 VARCHAR(64) NULL AFTER mime_type,
  ADD COLUMN profile_json JSON NULL AFTER extracted_text,
  ADD COLUMN profile_model VARCHAR(100) NULL AFTER profile_json,
  ADD COLUMN profile_analyzed_at TIMESTAMP NULL AFTER profile_model;

ALTER TABLE applications
  ADD COLUMN preference_id INT NULL AFTER resume_id,
  ADD COLUMN match_score TINYINT UNSIGNED NULL AFTER status,
  ADD COLUMN match_analysis JSON NULL AFTER match_score,
  ADD COLUMN ai_model VARCHAR(100) NULL AFTER email_body,
  ADD COLUMN generated_at TIMESTAMP NULL AFTER ai_model,
  ADD COLUMN approved_at TIMESTAMP NULL AFTER generated_at,
  ADD COLUMN gmail_message_id VARCHAR(255) NULL AFTER sent_at,
  ADD COLUMN gmail_thread_id VARCHAR(255) NULL AFTER gmail_message_id,
  ADD COLUMN sent_to_email VARCHAR(320) NULL AFTER gmail_thread_id,
  ADD COLUMN error_message TEXT NULL AFTER sent_to_email;

ALTER TABLE applications
  ADD CONSTRAINT fk_applications_preference
  FOREIGN KEY (preference_id) REFERENCES job_preferences(id) ON DELETE SET NULL;

CREATE INDEX idx_applications_job_status ON applications (job_id, status);
CREATE INDEX idx_applications_sent_at ON applications (sent_at);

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
);

CREATE TABLE IF NOT EXISTS oauth_states (
  state_token VARCHAR(128) PRIMARY KEY,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
