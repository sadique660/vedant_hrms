import { api, apiDelete, apiGet, apiPost, apiPut } from "@/lib/api";
import type {
  ApiResponse,
  Department,
  Designation,
  EmployeeListItem,
  EmployeeProfile,
  LeaveBalanceRow,
  PaginationMeta,
  WorkMode,
} from "@/types";

export interface EmployeeListParams {
  page?: number;
  limit?: number;
  search?: string;
  departmentId?: string;
  designationId?: string;
  status?: string;
  employmentType?: string;
  workMode?: WorkMode;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
  includeArchived?: boolean;
  /** Joining-date window, used by the dashboard New Employees tile. */
  joinedFrom?: string;
  joinedTo?: string;
}

/** List needs the pagination envelope, so it can't use the apiGet unwrapper. */
export async function listEmployees(params: EmployeeListParams) {
  const { data } = await api.get<ApiResponse<EmployeeListItem[]>>("/employees", { params });
  return {
    items: data.data,
    meta: data.meta as PaginationMeta,
  };
}

export function getEmployee(id: string) {
  return apiGet<EmployeeProfile>(`/employees/${id}`);
}

export function getLeaveBalance(id: string, year?: number) {
  return apiGet<LeaveBalanceRow[]>(`/employees/${id}/leave-balance`, {
    params: year ? { year } : undefined,
  });
}

export interface CreateEmployeePayload {
  firstName: string;
  middleName?: string;
  lastName: string;
  workEmail: string;
  personalEmail?: string;
  phone?: string;
  dateOfBirth?: string;
  gender?: string;
  maritalStatus?: string;
  bloodGroup?: string;
  panNumber?: string;
  aadhaarNumber?: string;
  currentAddressLine1?: string;
  currentCity?: string;
  currentState?: string;
  currentPostalCode?: string;
  dateOfJoining: string;
  employmentType?: string;
  workMode?: WorkMode;
  status?: string;
  departmentId?: string;
  designationId?: string;
  officeLocationId?: string;
  probationMonths?: number;
  salary?: { annualCtc: number };
  bankDetails?: {
    accountHolderName: string;
    bankName: string;
    branchName?: string;
    accountNumber: string;
    ifscCode: string;
    accountType?: string;
  };
  createLogin?: boolean;
  role?: "HR_ADMIN" | "EMPLOYEE";
  sendWelcomeEmail?: boolean;
}

export interface CreateEmployeeResult {
  employee: EmployeeProfile;
  /** Present whenever the welcome email did NOT actually go out. */
  temporaryPassword?: string;
  welcomeEmailSent: boolean;
  welcomeEmailReason?: string;
}

export function createEmployee(payload: CreateEmployeePayload) {
  return apiPost<CreateEmployeeResult>("/employees", payload);
}

export function updateEmployee(id: string, payload: Partial<CreateEmployeePayload>) {
  return apiPut<EmployeeProfile>(`/employees/${id}`, payload);
}

/**
 * Issues a fresh temporary password for an employee who cannot get in.
 *
 * `temporaryPassword` comes back only when the email did not go out — the
 * account must never be left with a password nobody knows.
 */
export function resetEmployeePassword(id: string) {
  return apiPost<{
    email: string;
    temporaryPassword?: string;
    emailSent: boolean;
    emailReason?: string;
  }>(`/employees/${id}/reset-password`);
}

export function archiveEmployee(id: string) {
  return apiDelete<null>(`/employees/${id}`);
}

export function restoreEmployee(id: string) {
  return apiPost<EmployeeProfile>(`/employees/${id}/restore`);
}

export function reviseSalary(
  id: string,
  payload: {
    annualCtc: number;
    effectiveFrom?: string;
    revisionReason?: string;
    pfApplicable?: boolean;
    ptApplicable?: boolean;
    tdsApplicable?: boolean;
    /** Omit to use the company default; 0 means deduct nothing. */
    pfPercent?: number;
    ptAmount?: number;
    tdsPercent?: number;
  },
) {
  return apiPost(`/employees/${id}/salary`, payload);
}

/* --- Org structure -------------------------------------------------------- */

export async function listDepartments(params: { search?: string; limit?: number } = {}) {
  const { data } = await api.get<ApiResponse<Department[]>>("/departments", {
    params: { limit: 100, ...params },
  });
  return data.data;
}

export async function listDesignations(
  params: { search?: string; departmentId?: string; limit?: number } = {},
) {
  const { data } = await api.get<ApiResponse<Designation[]>>("/designations", {
    params: { limit: 100, ...params },
  });
  return data.data;
}

/* --- Sub-resources -------------------------------------------------------- */

type SubResource =
  | "bank-details"
  | "education"
  | "experience"
  | "emergency-contacts"
  | "documents";

export function addSubResource<T>(employeeId: string, resource: SubResource, body: unknown) {
  return apiPost<T>(`/employees/${employeeId}/${resource}`, body);
}

export function updateSubResource<T>(
  employeeId: string,
  resource: SubResource,
  rowId: string,
  body: unknown,
) {
  return apiPut<T>(`/employees/${employeeId}/${resource}/${rowId}`, body);
}

export function deleteSubResource(employeeId: string, resource: SubResource, rowId: string) {
  return apiDelete<null>(`/employees/${employeeId}/${resource}/${rowId}`);
}
