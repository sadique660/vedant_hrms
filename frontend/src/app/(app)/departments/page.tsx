"use client";

import * as React from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
  Building2,
  Plus,
  Search,
  Pencil,
  Trash2,
  Users,
  Loader2,
  X,
  TriangleAlert,
  Lock,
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
import {
  createDepartment,
  deleteDepartment,
  listDepartmentsPaged,
  updateDepartment,
} from "@/services/org.service";
import { listEmployees } from "@/services/employee.service";
import { getErrorMessage } from "@/lib/api";
import { getInitials } from "@/lib/format";
import { useAuthStore } from "@/store/auth.store";
import type { Department } from "@/types";

const selectClass =
  "h-9 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25";

/** Create/edit dialog. `department` null means create. */
function DepartmentDialog({
  department,
  open,
  onOpenChange,
}: {
  department: Department | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = React.useState("");
  const [code, setCode] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [headId, setHeadId] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);

  // Reset the form whenever the dialog opens for a different row.
  React.useEffect(() => {
    if (!open) return;
    setName(department?.name ?? "");
    setCode(department?.code ?? "");
    setDescription(department?.description ?? "");
    setHeadId(department?.head?.id ?? "");
    setError(null);
  }, [open, department]);

  const { data: employees } = useQuery({
    queryKey: ["employees", "picker"],
    queryFn: () => listEmployees({ limit: 100, status: "ACTIVE" }),
    enabled: open,
    staleTime: 60_000,
  });

  const mutation = useMutation({
    mutationFn: () => {
      const payload = {
        name: name.trim(),
        code: code.trim() || undefined,
        description: description.trim() || undefined,
        headId: headId || undefined,
      };
      return department
        ? updateDepartment(department.id, payload)
        : createDepartment(payload);
    },
    onSuccess: () => {
      toast.success(department ? "Department updated" : "Department created");
      void queryClient.invalidateQueries({ queryKey: ["departments"] });
      onOpenChange(false);
    },
    onError: (mutationError) => setError(getErrorMessage(mutationError)),
  });

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px]" />
        <DialogPrimitive.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-card border border-line bg-surface shadow-[var(--shadow-raised)]">
          <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div>
              <DialogPrimitive.Title className="text-[15px] font-semibold text-ink">
                {department ? "Edit department" : "New department"}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-0.5 text-xs text-ink-muted">
                Departments group employees and scope departmental notices.
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close className="rounded-md p-1.5 text-ink-muted transition-colors hover:bg-surface-3 hover:text-ink">
              <X className="size-4" />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          </div>

          <div className="space-y-4 px-5 py-4">
            <div>
              <label htmlFor="dept-name" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                Name <span className="text-critical-ink">*</span>
              </label>
              <Input
                id="dept-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Engineering"
              />
            </div>

            <div>
              <label htmlFor="dept-code" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                Code
              </label>
              <Input
                id="dept-code"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="Derived from the name if left blank"
                className="font-mono uppercase"
              />
            </div>

            <div>
              <label htmlFor="dept-head" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                Department head
              </label>
              <select
                id="dept-head"
                className={selectClass}
                value={headId}
                onChange={(event) => setHeadId(event.target.value)}
              >
                <option value="">Unassigned</option>
                {employees?.items.map((employee) => (
                  <option key={employee.id} value={employee.id}>
                    {employee.fullName} — {employee.designation?.title ?? "—"}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="dept-desc" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                Description
              </label>
              <textarea
                id="dept-desc"
                rows={3}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none placeholder:text-ink-muted focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25"
                placeholder="What this department is responsible for"
              />
            </div>

            {error && (
              <p className="rounded-lg border border-critical/40 bg-critical-tint px-3 py-2 text-xs text-critical-ink">
                {error}
              </p>
            )}
          </div>

          <div className="flex justify-end gap-2 border-t border-line px-5 py-4">
            <DialogPrimitive.Close asChild>
              <Button variant="outline">Cancel</Button>
            </DialogPrimitive.Close>
            <Button
              onClick={() => mutation.mutate()}
              disabled={name.trim().length < 2 || mutation.isPending}
            >
              {mutation.isPending && <Loader2 className="size-4 animate-spin" />}
              {department ? "Save changes" : "Create department"}
            </Button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export default function DepartmentsPage() {
  const queryClient = useQueryClient();
  const isAdmin = useAuthStore((state) => state.isAdmin());

  const [search, setSearch] = React.useState("");
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Department | null>(null);

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["departments", "list"],
    queryFn: () => listDepartmentsPaged({ limit: 100 }),
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteDepartment(id),
    onSuccess: () => {
      toast.success("Department deleted");
      void queryClient.invalidateQueries({ queryKey: ["departments"] });
    },
    // The API refuses to delete a department that still has employees.
    onError: (mutationError) =>
      toast.error(getErrorMessage(mutationError), { duration: 6000 }),
  });

  const rows = React.useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle || !data) return data?.items ?? [];
    return data.items.filter((department) =>
      [department.name, department.code, department.head?.fullName]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(needle),
    );
  }, [data, search]);

  const totalEmployees = React.useMemo(
    () => (data?.items ?? []).reduce((sum, d) => sum + (d.employeeCount ?? 0), 0),
    [data],
  );

  return (
    <div className="flex min-h-full flex-col">

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Departments</h1>
          <p className="mt-0.5 text-sm text-ink-muted">
            {data
              ? `${data.items.length} department${data.items.length === 1 ? "" : "s"} · ${totalEmployees} employees`
              : "Loading…"}
          </p>
        </div>

        {isAdmin && (
          <Button
            onClick={() => {
              setEditing(null);
              setDialogOpen(true);
            }}
          >
            <Plus className="size-4" />
            New department
          </Button>
        )}
      </div>

      <div className="mb-3 max-w-xs">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search departments"
            className="pl-9"
            aria-label="Search departments"
          />
        </div>
      </div>

      {isError ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-critical-tint text-critical-ink">
              <TriangleAlert className="size-5" />
            </span>
            <p className="text-sm font-semibold text-ink">Could not load departments</p>
            <p className="max-w-sm text-xs text-ink-muted">{getErrorMessage(error)}</p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="px-0 py-0">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-5">Department</TableHead>
                  <TableHead className="hidden md:table-cell">Code</TableHead>
                  <TableHead>Head</TableHead>
                  <TableHead className="text-right">Employees</TableHead>
                  <TableHead className="hidden text-right lg:table-cell">Designations</TableHead>
                  <TableHead>Status</TableHead>
                  {isAdmin && <TableHead className="pr-5 text-right">Actions</TableHead>}
                </TableRow>
              </TableHeader>

              <TableBody>
                {isLoading &&
                  Array.from({ length: 5 }).map((_, index) => (
                    <TableRow key={index} className="hover:bg-transparent">
                      <TableCell colSpan={7} className="pl-5">
                        <Skeleton className="h-8 w-full" />
                      </TableCell>
                    </TableRow>
                  ))}

                {!isLoading && rows.length === 0 && (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={7} className="py-14 text-center">
                      <span className="mx-auto mb-3 grid size-11 place-items-center rounded-full bg-surface-3 text-ink-muted">
                        <Building2 className="size-5" />
                      </span>
                      <p className="text-sm font-medium text-ink">
                        {search ? "No matching departments" : "No departments yet"}
                      </p>
                      <p className="mt-1 text-xs text-ink-muted">
                        {search
                          ? "Try a different search."
                          : "Create one to start grouping employees."}
                      </p>
                    </TableCell>
                  </TableRow>
                )}

                {rows.map((department) => (
                  <TableRow key={department.id}>
                    <TableCell className="pl-5">
                      <p className="text-[13px] font-medium text-ink">{department.name}</p>
                      {department.description && (
                        <p className="max-w-[22rem] truncate text-[11px] text-ink-muted">
                          {department.description}
                        </p>
                      )}
                    </TableCell>

                    <TableCell className="hidden font-mono text-xs md:table-cell">
                      {department.code}
                    </TableCell>

                    <TableCell>
                      {department.head ? (
                        <Link
                          href={`/employees/${department.head.id}`}
                          className="flex items-center gap-2 hover:underline"
                        >
                          <Avatar className="size-7">
                            {department.head.photoUrl && (
                              <AvatarImage src={department.head.photoUrl} alt="" />
                            )}
                            <AvatarFallback>
                              {getInitials(department.head.fullName)}
                            </AvatarFallback>
                          </Avatar>
                          <span className="text-[13px] text-ink">{department.head.fullName}</span>
                        </Link>
                      ) : (
                        <span className="text-xs text-ink-muted">Unassigned</span>
                      )}
                    </TableCell>

                    <TableCell className="text-right">
                      <Link
                        href={`/employees?departmentId=${department.id}`}
                        className="inline-flex items-center gap-1 text-[13px] font-medium text-ink tabular hover:underline"
                      >
                        <Users className="size-3.5 text-ink-muted" aria-hidden />
                        {department.employeeCount ?? 0}
                      </Link>
                    </TableCell>

                    <TableCell className="hidden text-right text-[13px] tabular lg:table-cell">
                      {department.designationCount ?? 0}
                    </TableCell>

                    <TableCell>
                      <Badge variant={department.isActive ? "good" : "default"}>
                        {department.isActive ? "Active" : "Inactive"}
                      </Badge>
                    </TableCell>

                    {isAdmin && (
                      <TableCell className="pr-5 text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`Edit ${department.name}`}
                            onClick={() => {
                              setEditing(department);
                              setDialogOpen(true);
                            }}
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`Delete ${department.name}`}
                            disabled={remove.isPending}
                            onClick={() => {
                              if (window.confirm(`Delete "${department.name}"?`)) {
                                remove.mutate(department.id);
                              }
                            }}
                          >
                            <Trash2 className="size-3.5 text-critical-ink" />
                          </Button>
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {!isAdmin && (
        <p className="mt-3 flex items-center gap-1.5 text-[11px] text-ink-muted">
          <Lock className="size-3" aria-hidden />
          Only HR can add or change departments.
        </p>
      )}

      <DepartmentDialog
        department={editing}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
      />
    </div>
  );
}
