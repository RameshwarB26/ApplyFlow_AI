-- Migration: 001_phase2_schema
-- Description: Phase 2 schema additions for resumes, job preferences, and jobs with duplicate-detection indexes.
-- Note: Executed safely and idempotently via src/db/migrate.ts for MySQL 8.0 compatibility.

ALTER TABLE resumes
  ADD COLUMN stored_filename VARCHAR(255) NULL AFTER filename,
  ADD COLUMN mime_type VARCHAR(100) NOT NULL DEFAULT 'application/pdf' AFTER stored_filename;

CREATE INDEX idx_resumes_is_active ON resumes (is_active);

ALTER TABLE job_preferences
  ADD COLUMN title VARCHAR(150) NOT NULL DEFAULT 'Default Preference' AFTER id,
  ADD COLUMN experience_level VARCHAR(100) NULL AFTER experience_years,
  ADD COLUMN created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER preferred_locations;

ALTER TABLE jobs
  ADD COLUMN hr_name VARCHAR(255) NULL AFTER company_name,
  ADD COLUMN job_url VARCHAR(1000) NULL AFTER job_description,
  ADD COLUMN location VARCHAR(255) NULL AFTER job_url,
  ADD COLUMN notes TEXT NULL AFTER location,
  ADD COLUMN normalized_company VARCHAR(255) NOT NULL DEFAULT '' AFTER source,
  ADD COLUMN normalized_role VARCHAR(255) NOT NULL DEFAULT '' AFTER normalized_company,
  ADD COLUMN normalized_hr_email VARCHAR(320) NOT NULL DEFAULT '' AFTER normalized_role,
  ADD COLUMN normalized_job_url VARCHAR(1000) NULL AFTER normalized_hr_email,
  ADD COLUMN updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP AFTER created_at;

UPDATE jobs
SET
  normalized_company = LOWER(TRIM(company_name)),
  normalized_role = LOWER(TRIM(role_title)),
  normalized_hr_email = LOWER(TRIM(hr_email)),
  normalized_job_url = NULLIF(LOWER(TRIM(job_url)), '')
WHERE normalized_company = '';

CREATE INDEX idx_jobs_norm_company_role ON jobs (normalized_company, normalized_role);
CREATE INDEX idx_jobs_norm_hr_email ON jobs (normalized_hr_email);
CREATE INDEX idx_jobs_norm_url ON jobs (normalized_job_url(255));
CREATE INDEX idx_jobs_source ON jobs (source);
CREATE INDEX idx_jobs_created_at ON jobs (created_at);
