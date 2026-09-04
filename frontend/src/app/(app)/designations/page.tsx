"use client";

import * as React from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
  Network,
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  createDesignation,
  deleteDesignation,
  listDesignationsPaged,
  updateDesignation,
} from "@/services/org.service";
import { listDepartments } from "@/services/employee.service";
import { getErrorMessage } from "@/lib/api";
import { useAuthStore } from "@/store/auth.store";
import type { Designation } from "@/types";

const selectClass =
  "h-9 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25";

/** Seniority rank shown alongside the raw number. */
function levelLabel(level: number) {
  if (level <= 1) return "Entry";
  if (level <= 2) return "Junior";
  if (level <= 3) return "Mid";
  if (level <= 4) return "Senior";
  if (level <= 6) return "Lead";
  return "Executive";
}

function DesignationDialog({
  designation,
  open,
  onOpenChange,
}: {
  designation: Designation | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [title, setTitle] = React.useState("");
  const [code, setCode] = React.useState("");
  const [level, setLevel] = React.useState(1);
  const [departmentId, setDepartmentId] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setTitle(designation?.title ?? "");
    setCode(designation?.code ?? "");
    setLevel(designation?.level ?? 1);
    setDepartmentId(designation?.department?.id ?? "");
    setDescription(designation?.description ?? "");
    setError(null);
  }, [open, designation]);

  const { data: departments } = useQuery({
    queryKey: ["departments"],
    queryFn: () => listDepartments(),
    enabled: open,
    staleTime: 5 * 60_000,
  });

  const mutation = useMutation({
    mutationFn: () => {
      const payload = {
        title: title.trim(),
        code: code.trim() || undefined,
        level,
        departmentId: departmentId || undefined,
        description: description.trim() || undefined,
      };
      return designation
        ? updateDesignation(designation.id, payload)
        : createDesignation(payload);
    },
    onSuccess: () => {
      toast.success(designation ? "Designation updated" : "Designation created");
      void queryClient.invalidateQueries({ queryKey: ["designations"] });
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
                {designation ? "Edit designation" : "New designation"}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-0.5 text-xs text-ink-muted">
                Job titles employees can be assigned to.
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close className="rounded-md p-1.5 text-ink-muted transition-colors hover:bg-surface-3 hover:text-ink">
              <X className="size-4" />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          </div>

          <div className="space-y-4 px-5 py-4">
            <div>
              <label htmlFor="desig-title" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                Title <span className="text-critical-ink">*</span>
              </label>
              <Input
                id="desig-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Senior Software Engineer"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="desig-code" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                  Code
                </label>
                <Input
                  id="desig-code"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  placeholder="Auto"
                  className="font-mono uppercase"
                />
              </div>
              <div>
                <label htmlFor="desig-level" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                  Level
                </label>
                <Input
                  id="desig-level"
                  type="number"
                  min={1}
                  max={20}
                  value={level}
                  onChange={(event) => setLevel(Number(event.target.value))}
                />
                <p className="mt-1 text-[11px] text-ink-muted">
                  1 = most junior · {levelLabel(level)}
                </p>
              </div>
            </div>

            <div>
              <label htmlFor="desig-dept" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                Department
              </label>
              <select
                id="desig-dept"
                className={selectClass}
                value={departmentId}
                onChange={(event) => setDepartmentId(event.target.value)}
              >
                <option value="">Not tied to a department</option>
                {departments?.map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="desig-desc" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                Description
              </label>
              <textarea
                id="desig-desc"
                rows={3}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none placeholder:text-ink-muted focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25"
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
              disabled={title.trim().length < 2 || mutation.isPending}
            >
              {mutation.isPending && <Loader2 className="size-4 animate-spin" />}
              {designation ? "Save changes" : "Create designation"}
            </Button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export default function DesignationsPage() {
  const queryClient = useQueryClient();
  const isAdmin = useAuthStore((state) => state.isAdmin());

  const [search, setSearch] = React.useState("");
  const [departmentFilter, setDepartmentFilter] = React.useState("");
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<Designation | null>(null);

  const { data: departments } = useQuery({
    queryKey: ["departments"],
    queryFn: () => listDepartments(),
    staleTime: 5 * 60_000,
  });

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["designations", "list", departmentFilter],
    queryFn: () =>
      listDesignationsPaged({
        limit: 100,
        departmentId: departmentFilter || undefined,
      }),
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteDesignation(id),
    onSuccess: () => {
      toast.success("Designation deleted");
      void queryClient.invalidateQueries({ queryKey: ["designations"] });
    },
    // The API refuses if employees still hold the title.
    onError: (mutationError) =>
      toast.error(getErrorMessage(mutationError), { duration: 6000 }),
  });

  const rows = React.useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle || !data) return data?.items ?? [];
    return data.items.filter((designation) =>
      [designation.title, designation.code, designation.department?.name]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(needle),
    );
  }, [data, search]);

  return (
    <div className="flex min-h-full flex-col">

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Designations</h1>
          <p className="mt-0.5 text-sm text-ink-muted">
            {data
              ? `${data.items.length} job title${data.items.length === 1 ? "" : "s"} across the organisation`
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
            New designation
          </Button>
        )}
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[12rem] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-muted" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search designations"
            className="pl-9"
            aria-label="Search designations"
          />
        </div>

        <select
          value={departmentFilter}
          onChange={(event) => setDepartmentFilter(event.target.value)}
          aria-label="Filter by department"
          className="h-9 rounded-lg border border-line bg-surface px-3 text-sm text-ink-2 outline-none focus-visible:border-brand"
        >
          <option value="">All departments</option>
          {departments?.map((department) => (
            <option key={department.id} value={department.id}>
              {department.name}
            </option>
          ))}
        </select>
      </div>

      {isError ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-critical-tint text-critical-ink">
              <TriangleAlert className="size-5" />
            </span>
            <p className="text-sm font-semibold text-ink">Could not load designations</p>
            <p className="max-w-sm text-xs text-ink-muted">{getErrorMessage(error)}</p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="px-0 py-0">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-5">Title</TableHead>
                  <TableHead className="hidden md:table-cell">Code</TableHead>
                  <TableHead>Department</TableHead>
                  <TableHead>Level</TableHead>
                  <TableHead className="text-right">Employees</TableHead>
                  <TableHead>Status</TableHead>
                  {isAdmin && <TableHead className="pr-5 text-right">Actions</TableHead>}
                </TableRow>
              </TableHeader>

              <TableBody>
                {isLoading &&
                  Array.from({ length: 6 }).map((_, index) => (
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
                        <Network className="size-5" />
                      </span>
                      <p className="text-sm font-medium text-ink">
                        {search || departmentFilter
                          ? "No matching designations"
                          : "No designations yet"}
                      </p>
                      <p className="mt-1 text-xs text-ink-muted">
                        {search || departmentFilter
                          ? "Try clearing the filters."
                          : "Create job titles so employees can be assigned to them."}
                      </p>
                    </TableCell>
                  </TableRow>
                )}

                {rows.map((designation) => (
                  <TableRow key={designation.id}>
                    <TableCell className="pl-5">
                      <p className="text-[13px] font-medium text-ink">{designation.title}</p>
                      {designation.description && (
                        <p className="max-w-[20rem] truncate text-[11px] text-ink-muted">
                          {designation.description}
                        </p>
                      )}
                    </TableCell>

                    <TableCell className="hidden font-mono text-xs md:table-cell">
                      {designation.code}
                    </TableCell>

                    <TableCell className="text-[13px]">
                      {designation.department?.name ?? (
                        <span className="text-ink-muted">—</span>
                      )}
                    </TableCell>

                    <TableCell>
                      <Badge variant="outline">
                        L{designation.level} · {levelLabel(designation.level)}
                      </Badge>
                    </TableCell>

                    <TableCell className="text-right">
                      <Link
                        href={`/employees?designationId=${designation.id}`}
                        className="inline-flex items-center gap-1 text-[13px] font-medium text-ink tabular hover:underline"
                      >
                        <Users className="size-3.5 text-ink-muted" aria-hidden />
                        {designation.employeeCount ?? 0}
                      </Link>
                    </TableCell>

                    <TableCell>
                      <Badge variant={designation.isActive ? "good" : "default"}>
                        {designation.isActive ? "Active" : "Inactive"}
                      </Badge>
                    </TableCell>

                    {isAdmin && (
                      <TableCell className="pr-5 text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`Edit ${designation.title}`}
                            onClick={() => {
                              setEditing(designation);
                              setDialogOpen(true);
                            }}
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            aria-label={`Delete ${designation.title}`}
                            disabled={remove.isPending}
                            onClick={() => {
                              if (window.confirm(`Delete "${designation.title}"?`)) {
                                remove.mutate(designation.id);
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
          Only HR can add or change designations.
        </p>
      )}

      <DesignationDialog
        designation={editing}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
      />
    </div>
  );
}
