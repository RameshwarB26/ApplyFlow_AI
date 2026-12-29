CREATE DATABASE IF NOT EXISTS job_automation_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE job_automation_db;

CREATE TABLE IF NOT EXISTS resumes (
  id INT AUTO_INCREMENT PRIMARY KEY,
  filename VARCHAR(255) NOT NULL,
  file_path VARCHAR(500) NOT NULL,
  file_size INT NOT NULL DEFAULT 0,
  extracted_text LONGTEXT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS job_preferences (
  id INT AUTO_INCREMENT PRIMARY KEY,
  target_roles JSON NOT NULL,
  skills JSON NOT NULL,
  experience_years INT NULL,
  preferred_locations JSON NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS jobs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  company_name VARCHAR(255) NOT NULL,
  role_title VARCHAR(255) NOT NULL,
  hr_email VARCHAR(320) NOT NULL,
  job_description LONGTEXT NOT NULL,
  source ENUM('manual', 'bulk') NOT NULL DEFAULT 'manual',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_jobs_hr_email (hr_email)
);

CREATE TABLE IF NOT EXISTS applications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  job_id INT NOT NULL,
  resume_id INT NULL,
  status ENUM('pending_review', 'approved', 'sending', 'sent', 'rejected', 'failed') NOT NULL DEFAULT 'pending_review',
  email_subject VARCHAR(500) NULL,
  email_body LONGTEXT NULL,
  sent_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_applications_job FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE,
  CONSTRAINT fk_applications_resume FOREIGN KEY (resume_id) REFERENCES resumes(id) ON DELETE SET NULL,
  INDEX idx_applications_status (status),
  INDEX idx_applications_created_at (created_at)
);
