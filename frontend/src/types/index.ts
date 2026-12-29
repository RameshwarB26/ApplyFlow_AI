export type ApplicationStatus =
  | 'pending_review'
  | 'approved'
  | 'sending'
  | 'sent'
  | 'rejected'
  | 'failed';

export interface DashboardStats {
  totalJobs: number;
  pendingReview: number;
  approved: number;
  sending: number;
  sent: number;
  failed: number;
  activeResumes: number;
}

export interface RecentApplication {
  id: number;
  companyName: string;
  roleTitle: string;
  hrEmail: string;
  status: ApplicationStatus;
  source: 'manual' | 'bulk';
  createdAt: string;
  sentAt: string | null;
}

export interface RecentJobSummary {
  id: number;
  companyName: string;
  jobRole: string;
  hrEmail: string;
  location: string | null;
  source: 'manual' | 'bulk';
  applicationStatus: ApplicationStatus | null;
  createdAt: string;
}

export interface DatabaseConnectionState {
  connected: boolean;
  databaseName: string;
  error?: string;
}

export interface DashboardOverview {
  stats: DashboardStats;
  recentApplications: RecentApplication[];
  recentJobs: RecentJobSummary[];
  database: DatabaseConnectionState;
}

export interface GeminiStatus {
  configured: boolean;
  provider: string;
  model: string;
}

export interface GmailConnectionStatus {
  oauthConfigured: boolean;
  connected: boolean;
  emailAddress: string | null;
  tokenExpiry: string | null;
  hasRefreshToken: boolean;
  /** True only when the stored scope includes https://www.googleapis.com/auth/gmail.send */
  hasSendScope: boolean;
}

export interface HealthResponse {
  status: string;
  service: string;
  phase: number;
  timestamp: string;
  database: {
    connected: boolean;
    database: string;
    host: string;
    port: number;
    error?: string;
  };
  gemini: GeminiStatus;
  gmail: GmailConnectionStatus;
}

export interface ResumeExperienceItem {
  company: string;
  role: string;
  duration: string;
  highlights: string[];
}

export interface ResumeProjectItem {
  name: string;
  technologies: string[];
  highlights: string[];
}

export interface ResumeEducationItem {
  institution: string;
  degree: string;
  year: string;
}

export interface ResumeProfile {
  candidateName: string | null;
  email: string | null;
  phone: string | null;
  location: string | null;
  summary: string;
  skills: string[];
  experience: ResumeExperienceItem[];
  projects: ResumeProjectItem[];
  education: ResumeEducationItem[];
  certifications: string[];
  achievements: string[];
}

export interface ResumeRecord {
  id: number;
  filename: string;
  fileSize: number;
  mimeType: string;
  isDefault: boolean;
  profileAnalyzed: boolean;
  profileModel: string | null;
  profileAnalyzedAt: string | null;
  profile: ResumeProfile | null;
  createdAt: string;
  updatedAt: string;
}

export interface JobPreferenceRecord {
  id: number;
  title: string;
  targetRoles: string[];
  skills: string[];
  preferredLocations: string[];
  experienceLevel: string | null;
  experienceYears: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface JobPreferenceInput {
  title: string;
  targetRoles: string[];
  skills: string[];
  preferredLocations: string[];
  experienceLevel: string | null;
  experienceYears: number | null;
}

export interface JobRecord {
  id: number;
  companyName: string;
  hrName: string | null;
  hrEmail: string;
  jobRole: string;
  jobDescription: string;
  jobUrl: string | null;
  location: string | null;
  notes: string | null;
  source: 'manual' | 'bulk';
  applicationId: number | null;
  applicationStatus: ApplicationStatus | null;
  createdAt: string;
  updatedAt: string;
}

export interface JobInput {
  companyName: string;
  hrName?: string | null;
  hrEmail: string;
  jobRole: string;
  jobDescription: string;
  jobUrl?: string | null;
  location?: string | null;
  notes?: string | null;
}

export interface BulkImportRowResult {
  rowNumber: number;
  status: 'valid' | 'duplicate' | 'error';
  errors: string[];
  duplicateReason?: string;
  existingJobId?: number;
  data: JobInput;
}

export interface BulkImportPreviewResponse {
  filename: string;
  summary: {
    totalRows: number;
    validCount: number;
    duplicateCount: number;
    errorCount: number;
  };
  rows: BulkImportRowResult[];
}

export interface BulkImportExecuteResponse {
  summary: {
    totalRows: number;
    importedCount: number;
    duplicateCount: number;
    failedCount: number;
  };
  importedJobs: JobRecord[];
  duplicates: BulkImportRowResult[];
  errors: BulkImportRowResult[];
}

export interface MatchAnalysis {
  fitVerdict: 'Strong Fit' | 'Good Fit' | 'Moderate Fit' | 'Partial Fit';
  matchSummary: string;
  matchedSkills: string[];
  missingSkills: string[];
  verifiedHighlightsUsed: string[];
}

export interface ApplicationRecord {
  id: number;
  jobId: number;
  resumeId: number | null;
  resumeFilename: string | null;
  preferenceId: number | null;
  companyName: string;
  hrName: string | null;
  hrEmail: string;
  jobRole: string;
  jobUrl: string | null;
  location: string | null;
  source: 'manual' | 'bulk';
  status: ApplicationStatus;
  matchScore: number | null;
  matchAnalysis: MatchAnalysis | null;
  emailSubject: string | null;
  emailBody: string | null;
  aiModel: string | null;
  generatedAt: string | null;
  approvedAt: string | null;
  sentAt: string | null;
  gmailMessageId: string | null;
  gmailThreadId: string | null;
  sentToEmail: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApplicationsListResponse {
  applications: ApplicationRecord[];
  total: number;
  page: number;
  limit: number;
  counts: Record<ApplicationStatus | 'all', number>;
}
