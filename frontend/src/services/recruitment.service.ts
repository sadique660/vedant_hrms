import { api, apiGet, apiPost, apiPut, apiDelete } from "@/lib/api";
import type { ApiResponse, PaginationMeta } from "@/types";

export type JobStatus = "DRAFT" | "PUBLISHED" | "ON_HOLD" | "CLOSED";
export type ApplicationStatus =
  | "APPLIED"
  | "SHORTLISTED"
  | "INTERVIEW_SCHEDULED"
  | "INTERVIEWED"
  | "OFFERED"
  | "HIRED"
  | "REJECTED"
  | "WITHDRAWN";
export type InterviewMode = "IN_PERSON" | "PHONE" | "VIDEO";
export type InterviewOutcome = "PENDING" | "PASSED" | "FAILED" | "NO_SHOW";

export interface JobPosting {
  id: string;
  title: string;
  code: string;
  description: string;
  requirements: string | null;
  summary: string | null;
  employmentType: string;
  isRemote: boolean;
  openings: number;
  filledCount: number;
  openingsRemaining: number;
  minExperienceYears: number | null;
  maxExperienceYears: number | null;
  minSalary: number | null;
  maxSalary: number | null;
  showSalary: boolean;
  status: JobStatus;
  publishedAt: string | null;
  closingDate: string | null;
  createdAt: string;
  department: { id: string; name: string } | null;
  designation: { id: string; title: string } | null;
  officeLocation: { id: string; name: string; city: string | null } | null;
  applicationCount?: number;
  pipeline?: Partial<Record<ApplicationStatus, number>>;
}

export interface Interview {
  id: string;
  round: number;
  title: string | null;
  scheduledAt: string;
  durationMinutes: number;
  mode: InterviewMode;
  location: string | null;
  meetingLink: string | null;
  interviewers: string | null;
  outcome: InterviewOutcome;
  feedback: string | null;
  rating: number | null;
  invitationSentAt: string | null;
}

export interface JobApplication {
  id: string;
  applicationCode: string;
  firstName: string;
  lastName: string;
  fullName: string;
  email: string;
  phone: string;
  resumeUrl: string | null;
  coverLetter: string | null;
  linkedinUrl: string | null;
  portfolioUrl: string | null;
  currentCompany: string | null;
  currentCtc: number | null;
  expectedCtc: number | null;
  noticePeriodDays: number | null;
  totalExperienceYears: number | null;
  source: string;
  status: ApplicationStatus;
  rating: number | null;
  reviewNote: string | null;
  rejectionReason: string | null;
  appliedAt: string;
  reviewedAt: string | null;
  jobPosting: {
    id: string;
    title: string;
    code: string;
    department: { name: string } | null;
    designation: { id: string; title: string } | null;
    officeLocationId: string | null;
    employmentType: string;
  };
  interviews: Interview[];
  hiredEmployee: { id: string; employeeCode: string } | null;
}

/* --- Public careers (no auth) ---------------------------------------------- */

export function listPublicJobs() {
  return apiGet<JobPosting[]>("/careers/jobs");
}

export function getPublicJob(id: string) {
  return apiGet<JobPosting>(`/careers/jobs/${id}`);
}

export interface ApplyPayload {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  resumeUrl?: string;
  coverLetter?: string;
  linkedinUrl?: string;
  portfolioUrl?: string;
  currentCompany?: string;
  currentCtc?: number;
  expectedCtc?: number;
  noticePeriodDays?: number;
  totalExperienceYears?: number;
}

export function applyToJob(jobId: string, payload: ApplyPayload) {
  return apiPost<{ applicationCode: string; jobTitle: string; email: string }>(
    `/careers/jobs/${jobId}/apply`,
    payload,
  );
}

/* --- Admin: jobs ----------------------------------------------------------- */

export async function listJobs(params: { page?: number; limit?: number; status?: string; search?: string } = {}) {
  const { data } = await api.get<ApiResponse<JobPosting[]>>("/recruitment/jobs", { params });
  return { items: data.data, meta: data.meta as PaginationMeta };
}

export function getJob(id: string) {
  return apiGet<JobPosting>(`/recruitment/jobs/${id}`);
}

export interface JobPayload {
  title: string;
  description: string;
  requirements?: string;
  summary?: string;
  departmentId?: string;
  designationId?: string;
  officeLocationId?: string;
  employmentType?: string;
  isRemote?: boolean;
  openings?: number;
  minExperienceYears?: number;
  maxExperienceYears?: number;
  minSalary?: number;
  maxSalary?: number;
  showSalary?: boolean;
  closingDate?: string;
  status?: JobStatus;
}

export function createJob(payload: JobPayload) {
  return apiPost<JobPosting>("/recruitment/jobs", payload);
}

export function updateJob(id: string, payload: Partial<JobPayload>) {
  return apiPut<JobPosting>(`/recruitment/jobs/${id}`, payload);
}

export function deleteJob(id: string) {
  return apiDelete<null>(`/recruitment/jobs/${id}`);
}

/* --- Admin: applications --------------------------------------------------- */

export async function listApplications(
  params: { page?: number; limit?: number; status?: string; jobPostingId?: string; search?: string } = {},
) {
  const { data } = await api.get<
    ApiResponse<{ items: JobApplication[]; counts: Partial<Record<ApplicationStatus, number>> }>
  >("/recruitment/applications", { params });
  return { ...data.data, meta: data.meta as PaginationMeta };
}

export function getApplication(id: string) {
  return apiGet<JobApplication>(`/recruitment/applications/${id}`);
}

export function shortlistApplication(id: string, payload: { rating?: number; reviewNote?: string }) {
  return apiPut<JobApplication>(`/recruitment/applications/${id}/shortlist`, payload);
}

export function rejectApplication(
  id: string,
  payload: { rejectionReason: string; notifyCandidate?: boolean },
) {
  return apiPut<JobApplication & { emailSent: boolean; emailReason?: string }>(
    `/recruitment/applications/${id}/reject`,
    payload,
  );
}

export function offerApplication(id: string) {
  return apiPut<JobApplication & { emailSent: boolean }>(
    `/recruitment/applications/${id}/offer`,
  );
}

export interface HirePayload {
  dateOfJoining: string;
  workEmail: string;
  departmentId?: string;
  designationId?: string;
  employmentType?: string;
  annualCtc?: number;
  createLogin?: boolean;
  sendWelcomeEmail?: boolean;
  notifyCandidate?: boolean;
}

export function hireApplicant(id: string, payload: HirePayload) {
  return apiPost<{
    employee: { id: string; employeeCode: string };
    temporaryPassword?: string;
    welcomeEmailSent: boolean;
    welcomeEmailReason?: string;
    openingsRemaining: number;
  }>(`/recruitment/applications/${id}/hire`, payload);
}

export interface SchedulePayload {
  round?: number;
  title?: string;
  scheduledAt: string;
  durationMinutes?: number;
  mode: InterviewMode;
  location?: string;
  meetingLink?: string;
  interviewers?: string;
  notifyCandidate?: boolean;
}

export function scheduleInterview(applicationId: string, payload: SchedulePayload) {
  return apiPost<{
    interview: Interview;
    emailSent: boolean;
    emailReason: string;
    candidateEmail: string;
  }>(`/recruitment/applications/${applicationId}/interviews`, payload);
}

export function recordInterviewOutcome(
  interviewId: string,
  payload: { outcome: InterviewOutcome; feedback?: string; rating?: number },
) {
  return apiPut<Interview>(`/recruitment/interviews/${interviewId}/outcome`, payload);
}

export function getRecruitmentStats() {
  return apiGet<{
    openJobs: number;
    totalApplications: number;
    activeApplications: number;
    upcomingInterviews: number;
    byStatus: Partial<Record<ApplicationStatus, number>>;
  }>("/recruitment/stats");
}

/* --- Display helpers -------------------------------------------------------- */

/** Pipeline order, used for the funnel chips. */
export const PIPELINE_ORDER: ApplicationStatus[] = [
  "APPLIED",
  "SHORTLISTED",
  "INTERVIEW_SCHEDULED",
  "INTERVIEWED",
  "OFFERED",
  "HIRED",
  "REJECTED",
  "WITHDRAWN",
];

export const APPLICATION_VARIANT: Record<
  ApplicationStatus,
  "default" | "info" | "warning" | "good" | "critical" | "brand"
> = {
  APPLIED: "default",
  SHORTLISTED: "info",
  INTERVIEW_SCHEDULED: "warning",
  INTERVIEWED: "warning",
  OFFERED: "brand",
  HIRED: "good",
  REJECTED: "critical",
  WITHDRAWN: "default",
};

export const JOB_STATUS_VARIANT: Record<JobStatus, "good" | "warning" | "default" | "critical"> = {
  PUBLISHED: "good",
  DRAFT: "warning",
  ON_HOLD: "warning",
  CLOSED: "default",
};

/** Terminal states — no further action is possible. */
export const isClosed = (status: ApplicationStatus) =>
  status === "HIRED" || status === "REJECTED" || status === "WITHDRAWN";
