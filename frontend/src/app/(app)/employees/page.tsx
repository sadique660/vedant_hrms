"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import {
  X,
  Archive,
  ChevronLeft,
  ChevronRight,
  KeyRound,
  RefreshCw,
  Search,
  TriangleAlert,
  UserPlus,
  Users,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { EmployeeStatusBadge } from "@/components/employees/status-badge";
import { listDepartments, listEmployees } from "@/services/employee.service";
import { getErrorMessage } from "@/lib/api";
import { formatDate, getInitials, humanizeEnum } from "@/lib/format";
import { useAuthStore } from "@/store/auth.store";

const PAGE_SIZE = 15;

/** Debounces the search box so typing doesn't fire a request per keystroke. */
function useDebounced<T>(value: T, delay = 350) {
  const [debounced, setDebounced] = React.useState(value);
  React.useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

function EmployeesPageInner() {
  const isAdmin = useAuthStore((state) => state.isAdmin());
  const searchParams = useSearchParams();

  /*
   * A joining window, arriving from the dashboard's "New Employees" tile.
   *
   * Read once into state rather than watched: the dashboard sets the starting
   * point, and clearing it afterwards is the user's business, not something the
   * URL should keep reasserting.
   */
  const [joinedFrom, setJoinedFrom] = React.useState(() => searchParams.get("joinedFrom") ?? "");
  const [joinedTo, setJoinedTo] = React.useState(() => searchParams.get("joinedTo") ?? "");

  const [search, setSearch] = React.useState("");
  const [departmentId, setDepartmentId] = React.useState<string>("");
  const [status, setStatus] = React.useState<string>("");
  /*
   * Archived employees are hidden by default and reachable on purpose.
   *
   * Archiving removes someone from this list, and restoring them lives on their
   * profile — which is only linked from here. Without a way to show them, the
   * one action that undoes archiving could not be reached at all, and archiving
   * looked permanent when it never was.
   */
  const [showArchived, setShowArchived] = React.useState(false);
  const [page, setPage] = React.useState(1);

  const debouncedSearch = useDebounced(search);

  // Any filter change invalidates the current page number.
  React.useEffect(() => {
    setPage(1);
  }, [debouncedSearch, departmentId, status, showArchived, joinedFrom, joinedTo]);

  const { data: departments } = useQuery({
    queryKey: ["departments"],
    queryFn: () => listDepartments(),
    staleTime: 5 * 60_000,
  });

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ["employees", { debouncedSearch, departmentId, status, page, showArchived, joinedFrom, joinedTo }],
    queryFn: () =>
      listEmployees({
        page,
        limit: PAGE_SIZE,
        search: debouncedSearch || undefined,
        departmentId: departmentId || undefined,
        status: status || undefined,
        includeArchived: showArchived || undefined,
        joinedFrom: joinedFrom || undefined,
        joinedTo: joinedTo || undefined,
        sortBy: "employeeCode",
        sortOrder: "asc",
      }),
    // Keeps the previous page on screen while the next one loads.
    placeholderData: keepPreviousData,
  });

  const meta = data?.meta;
  const rows = data?.items ?? [];

  if (!isAdmin) {
    return (
      <div className="flex min-h-full flex-col">
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-surface-3 text-ink-muted">
              <Users className="size-5" />
            </span>
            <p className="text-sm font-semibold text-ink">Directory not available</p>
            <p className="max-w-sm text-xs text-ink-muted">
              The employee directory is restricted to HR. You can view your own record from
              your profile.
            </p>
            <Button asChild size="sm" variant="outline" className="mt-1">
              <Link href="/profile">Go to my profile</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex min-h-full flex-col">

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Employees</h1>
          <p className="mt-0.5 text-sm text-ink-muted">
            {meta ? `${meta.total} employee${meta.total === 1 ? "" : "s"}` : "Loading…"}
            {departmentId && departments
              ? ` in ${departments.find((d) => d.id === departmentId)?.name ?? "department"}`
              : ""}
          </p>
        </div>

        <Button asChild>
          <Link href="/employees/new">
            <UserPlus className="size-4" />
            Add employee
          </Link>
        </Button>
      </div>

      {/* Filters live in one row above the table. */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[13rem] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search name, code, email, phone…"
            className="pl-9"
            aria-label="Search employees"
          />
        </div>

        <select
          value={departmentId}
          onChange={(event) => setDepartmentId(event.target.value)}
          aria-label="Filter by department"
          className="h-9 rounded-lg border border-line bg-surface px-3 text-sm text-ink-2 outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25"
        >
          <option value="">All departments</option>
          {departments?.map((department) => (
            <option key={department.id} value={department.id}>
              {department.name}
            </option>
          ))}
        </select>

        <select
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          aria-label="Filter by status"
          className="h-9 rounded-lg border border-line bg-surface px-3 text-sm text-ink-2 outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25"
        >
          <option value="">All statuses</option>
          {["ACTIVE", "PROBATION", "NOTICE_PERIOD", "ON_LEAVE", "RESIGNED", "TERMINATED"].map(
            (value) => (
              <option key={value} value={value}>
                {humanizeEnum(value)}
              </option>
            ),
          )}
        </select>

        <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-[13px] text-ink-2">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(event) => setShowArchived(event.target.checked)}
            className="size-4 accent-brand-strong"
          />
          Show archived
        </label>

        {joinedFrom && (
          <span className="flex items-center gap-2 rounded-lg border border-line bg-brand-tint px-3 py-2 text-[13px] text-brand-deep">
            Joined this month
            <button
              type="button"
              onClick={() => {
                setJoinedFrom("");
                setJoinedTo("");
              }}
              aria-label="Clear the joining filter"
              className="rounded p-0.5 hover:bg-surface"
            >
              <X className="size-3.5" />
            </button>
          </span>
        )}

        {(search || departmentId || status || showArchived || joinedFrom) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setSearch("");
              setDepartmentId("");
              setStatus("");
              setShowArchived(false);
              setJoinedFrom("");
              setJoinedTo("");
            }}
          >
            Clear
          </Button>
        )}
      </div>

      {isError ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-critical-tint text-critical-ink">
              <TriangleAlert className="size-5" />
            </span>
            <p className="text-sm font-semibold text-ink">Could not load employees</p>
            <p className="max-w-sm text-xs text-ink-muted">{getErrorMessage(error)}</p>
            <Button onClick={() => void refetch()} size="sm" className="mt-1">
              <RefreshCw className="size-3.5" />
              Try again
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="px-0 py-0">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-5">Employee</TableHead>
                  <TableHead className="hidden md:table-cell">Code</TableHead>
                  <TableHead className="hidden lg:table-cell">Department</TableHead>
                  <TableHead>Designation</TableHead>
                  <TableHead className="hidden xl:table-cell">Joined</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="pr-5 text-right">Access</TableHead>
                </TableRow>
              </TableHeader>

              <TableBody>
                {isLoading &&
                  Array.from({ length: 8 }).map((_, index) => (
                    <TableRow key={index} className="hover:bg-transparent">
                      <TableCell className="pl-5" colSpan={7}>
                        <Skeleton className="h-9 w-full" />
                      </TableCell>
                    </TableRow>
                  ))}

                {!isLoading && rows.length === 0 && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={7} className="py-14 text-center">
                      <span className="mx-auto mb-3 grid size-11 place-items-center rounded-full bg-surface-3 text-ink-muted">
                        <Users className="size-5" />
                      </span>
                      <p className="text-sm font-medium text-ink">No employees found</p>
                      <p className="mt-1 text-xs text-ink-muted">
                        {search || departmentId || status
                          ? "Try clearing the filters."
                          : "Add your first employee to get started."}
                      </p>
                    </TableCell>
                  </TableRow>
                )}

                {rows.map((employee) => (
                  <TableRow key={employee.id}>
                    <TableCell className="pl-5">
                      <Link
                        href={`/employees/${employee.id}`}
                        className="flex items-center gap-3 outline-none focus-visible:underline"
                      >
                        <Avatar className="size-8">
                          {employee.photoUrl && <AvatarImage src={employee.photoUrl} alt="" />}
                          <AvatarFallback>{getInitials(employee.fullName)}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-medium text-ink">
                            {employee.fullName}
                          </p>
                          <p className="truncate text-[11px] text-ink-muted">
                            {employee.workEmail}
                          </p>
                        </div>
                      </Link>
                    </TableCell>

                    <TableCell className="hidden font-mono text-xs md:table-cell tabular">
                      {employee.employeeCode}
                    </TableCell>

                    <TableCell className="hidden text-[13px] lg:table-cell">
                      {employee.department?.name ?? "—"}
                    </TableCell>

                    <TableCell className="text-[13px]">
                      {employee.designation?.title ?? "—"}
                    </TableCell>

                    <TableCell className="hidden text-xs xl:table-cell tabular">
                      {formatDate(employee.dateOfJoining)}
                      <span className="block text-[11px] text-ink-muted">
                        {employee.tenureYears === 0
                          ? "< 1 yr"
                          : `${employee.tenureYears} yr`}
                      </span>
                    </TableCell>

                    <TableCell>
                      {employee.deletedAt ? (
                        <Badge variant="default">
                          <Archive className="size-3" aria-hidden />
                          Archived
                        </Badge>
                      ) : (
                        <EmployeeStatusBadge status={employee.status} />
                      )}
                    </TableCell>

                    <TableCell className="pr-5 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {/*
                          No "Track" here any more. Tracking is a question about
                          a shift, so it is asked from the attendance roster,
                          where the day, the punch and the selfie are already on
                          screen. A directory row has no date attached to it,
                          and this link quietly meant "today" — which is the
                          wrong answer whenever HR is looking into last Tuesday.
                        */}
                        {employee.hasLogin ? (
                          <Badge variant="brand">
                            <KeyRound className="size-3" aria-hidden />
                            Has login
                          </Badge>
                        ) : (
                          <Badge variant="outline">No login</Badge>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>

          {meta && meta.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-line px-5 py-3">
              <p className="text-xs text-ink-muted tabular">
                Page {meta.page} of {meta.totalPages} · {meta.total} total
              </p>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!meta.hasPreviousPage || isFetching}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  <ChevronLeft className="size-3.5" />
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!meta.hasNextPage || isFetching}
                  onClick={() => setPage((current) => current + 1)}
                >
                  Next
                  <ChevronRight className="size-3.5" />
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

/**
 * useSearchParams opts the subtree into client rendering during prerender, so
 * the page itself stays a thin shell around a boundary.
 */
export default function EmployeesPage() {
  return (
    <React.Suspense fallback={<Skeleton className="h-[420px] rounded-card" />}>
      <EmployeesPageInner />
    </React.Suspense>
  );
}
