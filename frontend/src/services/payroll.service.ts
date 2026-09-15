import { api, apiGet, apiPost, apiPut } from "@/lib/api";
import type { ApiResponse, PaginationMeta, PayrollRunStatus, PayslipStatus } from "@/types";

export interface PayrollRunSummary {
  id: string;
  month: number;
  year: number;
  monthLabel: string;
  periodStart: string;
  periodEnd: string;
  payDate: string;
  status: PayrollRunStatus;
  totalEmployees: number;
  totalGross: number;
  totalDeductions: number;
  totalNetPay: number;
  totalEmployerCost: number;
  payslipCount: number;
  notes: string | null;
  approvedAt: string | null;
  paidAt: string | null;
  createdBy: { id: string; email: string } | null;
  approvedBy: { id: string; email: string } | null;
}

export interface PayslipRow {
  id: string;
  payslipNumber: string | null;
  fullName: string;
  status: PayslipStatus;
  totalDays: string;
  payableDays: string;
  presentDays: string;
  absentDays: string;
  lateCount: number;
  overtimeHours: string;
  grossEarnings: number;
  totalDeductions: number;
  netPay: number;
  bankAccountNumber: string | null;
  bankIfscCode: string | null;
  bankName: string | null;
  employee: {
    id: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
    photoUrl: string | null;
    department: { name: string } | null;
    designation: { title: string } | null;
  };
}

export interface PayrollRunDetail extends PayrollRunSummary {
  payslips: PayslipRow[];
}

export interface PayslipItem {
  id: string;
  name: string;
  code: string;
  type: "EARNING" | "DEDUCTION" | "EMPLOYER_CONTRIBUTION";
  fullAmount: number;
  amount: number;
  displayOrder: number;
}

export interface PayslipDetail {
  id: string;
  payslipNumber: string | null;
  monthLabel: string;
  status: PayslipStatus;
  totalDays: string;
  payableDays: string;
  presentDays: string;
  paidLeaveDays: string;
  absentDays: string;
  weekOffDays: string;
  holidayDays: string;
  lateCount: number;
  overtimeHours: string;
  grossEarnings: number;
  basicPaid: string;
  overtimePay: string;
  bonus: string;
  arrears: string;
  lossOfPayAmount: string;
  lateDeduction: string;
  pfEmployee: string;
  pfEmployer: string;
  esiEmployee: string;
  esiEmployer: string;
  professionalTax: string;
  tds: string;
  totalDeductions: number;
  netPay: number;
  bankAccountNumber: string | null;
  bankIfscCode: string | null;
  bankName: string | null;
  items: PayslipItem[];
  payrollRun: {
    month: number;
    year: number;
    payDate: string;
    periodStart: string;
    periodEnd: string;
    status: PayrollRunStatus;
  };
  employee: {
    id: string;
    employeeCode: string;
    firstName: string;
    fullName: string;
    lastName: string;
    workEmail: string;
    panNumber: string | null;
    uanNumber: string | null;
    dateOfJoining: string;
    department: { name: string } | null;
    designation: { title: string } | null;
  };
}

export interface PayrollPreview {
  month: number;
  year: number;
  monthLabel: string;
  periodStart: string;
  periodEnd: string;
  totalDays: number;
  payslips: {
    employee: {
      id: string;
      employeeCode: string;
      fullName: string;
      hasBankAccount: boolean;
    };
    payableDays: number;
    expectedDays: number;
    unrecordedDays: number;
    lossOfPayDays: number;
    grossEarnings: number;
    totalDeductions: number;
    netPay: number;
    tdsEstimated: boolean;
  }[];
  excluded: { employeeCode: string; fullName: string; reason: string }[];
  warnings: { employeeCode: string; message: string }[];
  totals: {
    totalEmployees: number;
    totalGross: number;
    totalDeductions: number;
    totalNetPay: number;
    totalEmployerCost: number;
  };
}

export async function listPayrollRuns(params: { page?: number; limit?: number; year?: number } = {}) {
  const { data } = await api.get<ApiResponse<PayrollRunSummary[]>>("/payroll", { params });
  return { items: data.data, meta: data.meta as PaginationMeta };
}

export function getPayrollRun(id: string) {
  return apiGet<PayrollRunDetail>(`/payroll/${id}`);
}

export function previewPayroll(body: { month: number; year: number }) {
  return apiPost<PayrollPreview>("/payroll/preview", body);
}

export function generatePayroll(body: {
  month: number;
  year: number;
  payDate?: string;
  notes?: string;
}) {
  return apiPost<{
    run: PayrollRunSummary;
    excluded: { employeeCode: string; reason: string }[];
    warnings: { employeeCode: string; message: string }[];
  }>("/payroll/generate", body);
}

export function approvePayroll(id: string) {
  return apiPut<PayrollRunSummary>(`/payroll/${id}/approve`);
}

export function markPayrollPaid(id: string) {
  return apiPut<PayrollRunSummary>(`/payroll/${id}/mark-paid`);
}

export function cancelPayroll(id: string, reason?: string) {
  return apiPut<PayrollRunSummary>(`/payroll/${id}/cancel`, { reason });
}

export async function listMyPayslips(params: { page?: number; limit?: number; year?: number } = {}) {
  const { data } = await api.get<
    ApiResponse<(PayslipRow & { monthLabel: string; payrollRun: { payDate: string; status: string } })[]>
  >("/payroll/payslips/me", { params });
  return { items: data.data, meta: data.meta as PaginationMeta };
}

export function getPayslip(id: string) {
  return apiGet<PayslipDetail>(`/payroll/payslips/${id}`);
}

export interface BankTransferSheet {
  runId: string;
  monthLabel: string;
  payDate: string;
  rows: {
    employeeCode: string;
    beneficiaryName: string;
    accountNumber: string | null;
    ifscCode: string | null;
    bankName: string | null;
    amount: number;
    hasBankDetails: boolean;
  }[];
  totalAmount: number;
  missingBankDetails: { employeeCode: string; beneficiaryName: string }[];
}

export function getBankTransferSheet(id: string) {
  return apiGet<BankTransferSheet>(`/payroll/${id}/bank-transfer`);
}

export const RUN_STATUS_VARIANT: Record<
  PayrollRunStatus,
  "good" | "warning" | "info" | "critical" | "default"
> = {
  PAID: "good",
  APPROVED: "good",
  PENDING_APPROVAL: "warning",
  PROCESSING: "info",
  DRAFT: "default",
  CANCELLED: "critical",
};
