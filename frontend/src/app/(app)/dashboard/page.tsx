"use client";

import { AdminDashboard } from "@/components/dashboard/admin-dashboard";
import { EmployeeDashboard } from "@/components/dashboard/employee-dashboard";
import { useAuthStore } from "@/store/auth.store";

/**
 * One route, two dashboards.
 *
 * The admin dashboard reads org-wide counts from an admin-only endpoint, so
 * rendering it for an EMPLOYEE would 403 on their very first screen after
 * signing in. The role decides which one loads.
 */
export default function DashboardPage() {
  const isAdmin = useAuthStore((state) => state.isAdmin());
  return isAdmin ? <AdminDashboard /> : <EmployeeDashboard />;
}
