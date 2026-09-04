import { api, apiPost, apiPut, apiDelete } from "@/lib/api";
import type { ApiResponse, Department, Designation, PaginationMeta } from "@/types";

export async function listDepartmentsPaged(params: {
  page?: number;
  limit?: number;
  search?: string;
  isActive?: boolean;
} = {}) {
  const { data } = await api.get<ApiResponse<Department[]>>("/departments", { params });
  return { items: data.data, meta: data.meta as PaginationMeta };
}

export interface DepartmentPayload {
  name: string;
  code?: string;
  description?: string;
  headId?: string;
  isActive?: boolean;
}

export function createDepartment(payload: DepartmentPayload) {
  return apiPost<Department>("/departments", payload);
}

export function updateDepartment(id: string, payload: Partial<DepartmentPayload>) {
  return apiPut<Department>(`/departments/${id}`, payload);
}

export function deleteDepartment(id: string) {
  return apiDelete<null>(`/departments/${id}`);
}

export async function listDesignationsPaged(params: {
  page?: number;
  limit?: number;
  search?: string;
  departmentId?: string;
} = {}) {
  const { data } = await api.get<ApiResponse<Designation[]>>("/designations", { params });
  return { items: data.data, meta: data.meta as PaginationMeta };
}

export interface DesignationPayload {
  title: string;
  code?: string;
  level?: number;
  description?: string;
  departmentId?: string;
  isActive?: boolean;
}

export function createDesignation(payload: DesignationPayload) {
  return apiPost<Designation>("/designations", payload);
}

export function updateDesignation(id: string, payload: Partial<DesignationPayload>) {
  return apiPut<Designation>(`/designations/${id}`, payload);
}

export function deleteDesignation(id: string) {
  return apiDelete<null>(`/designations/${id}`);
}
