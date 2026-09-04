"use client";

import * as React from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Megaphone, Loader2, X, Info, Send, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { createNotice, type NoticeAudience } from "@/services/notice.service";
import { listDepartments, listEmployees } from "@/services/employee.service";
import { getErrorMessage } from "@/lib/api";

const schema = z
  .object({
    title: z.string().trim().min(3, "Title must be at least 3 characters").max(220),
    content: z.string().trim().min(10, "Write at least 10 characters").max(20000),
    summary: z.string().trim().max(500).optional().or(z.literal("")),
    audience: z.enum(["EVERYONE", "DEPARTMENT", "SPECIFIC_EMPLOYEES"]),
    departmentId: z.string().optional().or(z.literal("")),
    employeeIds: z.array(z.string()).optional(),
    priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]),
    isPinned: z.boolean(),
    publishAt: z.string().optional().or(z.literal("")),
    expiresAt: z.string().optional().or(z.literal("")),
  })
  .refine((data) => data.audience !== "DEPARTMENT" || Boolean(data.departmentId), {
    message: "Choose a department",
    path: ["departmentId"],
  })
  .refine(
    (data) =>
      data.audience !== "SPECIFIC_EMPLOYEES" ||
      (data.employeeIds !== undefined && data.employeeIds.length > 0),
    { message: "Select at least one employee", path: ["employeeIds"] },
  )
  .refine(
    (data) => !data.expiresAt || !data.publishAt || data.expiresAt > data.publishAt,
    { message: "Expiry must be after the publish date", path: ["expiresAt"] },
  );

type FormValues = z.infer<typeof schema>;

const selectClass =
  "h-9 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25";

export function NoticeComposer() {
  const queryClient = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [selected, setSelected] = React.useState<string[]>([]);

  const {
    register,
    handleSubmit,
    watch,
    reset,
    setValue,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      title: "",
      content: "",
      summary: "",
      audience: "EVERYONE",
      departmentId: "",
      employeeIds: [],
      priority: "NORMAL",
      isPinned: false,
      publishAt: "",
      expiresAt: "",
    },
  });

  const audience = watch("audience") as NoticeAudience;
  const priority = watch("priority");
  const publishAt = watch("publishAt");

  const { data: departments } = useQuery({
    queryKey: ["departments"],
    queryFn: () => listDepartments(),
    staleTime: 5 * 60_000,
  });

  const { data: employees } = useQuery({
    queryKey: ["employees", "picker"],
    queryFn: () => listEmployees({ limit: 100, status: "ACTIVE" }),
    enabled: audience === "SPECIFIC_EMPLOYEES",
    staleTime: 60_000,
  });

  // Keep the checkbox list and the form value in step.
  React.useEffect(() => {
    setValue("employeeIds", selected, { shouldValidate: selected.length > 0 });
  }, [selected, setValue]);

  const mutation = useMutation({
    mutationFn: (values: FormValues & { status: "DRAFT" | "PUBLISHED" }) =>
      createNotice({
        title: values.title,
        content: values.content,
        summary: values.summary || undefined,
        audience: values.audience,
        departmentId: values.audience === "DEPARTMENT" ? values.departmentId : undefined,
        employeeIds: values.audience === "SPECIFIC_EMPLOYEES" ? selected : undefined,
        priority: values.priority,
        isPinned: values.isPinned,
        publishAt: values.publishAt || undefined,
        expiresAt: values.expiresAt || undefined,
        status: values.status,
      }),
    onSuccess: (notice) => {
      toast.success(
        notice.status === "PUBLISHED"
          ? "Notice published"
          : notice.status === "SCHEDULED"
            ? "Notice scheduled"
            : "Draft saved",
        {
          description:
            notice.status === "SCHEDULED"
              ? "It will go out automatically at the scheduled time."
              : notice.status === "PUBLISHED"
                ? "The audience has been notified."
                : undefined,
        },
      );
      void queryClient.invalidateQueries({ queryKey: ["notices"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      setOpen(false);
      setSelected([]);
      reset();
    },
    onError: (error) => toast.error(getErrorMessage(error, "Could not save the notice")),
  });

  const submit = (status: "DRAFT" | "PUBLISHED") =>
    handleSubmit((values) => mutation.mutate({ ...values, status }))();

  const willSchedule = Boolean(publishAt && new Date(publishAt) > new Date());

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger asChild>
        <Button>
          <Megaphone className="size-4" />
          New notice
        </Button>
      </DialogPrimitive.Trigger>

      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px]" />
        <DialogPrimitive.Content className="fixed left-1/2 top-1/2 z-50 max-h-[92dvh] w-[calc(100vw-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-card border border-line bg-surface shadow-[var(--shadow-raised)]">
          <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div>
              <DialogPrimitive.Title className="text-[15px] font-semibold text-ink">
                New notice
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-0.5 text-xs text-ink-muted">
                Only the chosen audience will see this.
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close className="rounded-md p-1.5 text-ink-muted transition-colors hover:bg-surface-3 hover:text-ink">
              <X className="size-4" />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          </div>

          <form className="space-y-4 px-5 py-4" onSubmit={(event) => event.preventDefault()}>
            <div>
              <label htmlFor="title" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                Title <span className="text-critical-ink">*</span>
              </label>
              <Input id="title" placeholder="What is this about?" {...register("title")} />
              {errors.title && (
                <p className="mt-1 text-xs text-critical-ink">{errors.title.message}</p>
              )}
            </div>

            <div>
              <label htmlFor="summary" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                Summary
              </label>
              <Input
                id="summary"
                placeholder="One line shown in lists and notifications"
                {...register("summary")}
              />
            </div>

            <div>
              <label htmlFor="content" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                Content <span className="text-critical-ink">*</span>
              </label>
              <textarea
                id="content"
                rows={6}
                placeholder="The full notice…"
                className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none placeholder:text-ink-muted focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25"
                {...register("content")}
              />
              {errors.content && (
                <p className="mt-1 text-xs text-critical-ink">{errors.content.message}</p>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="audience"
                  className="mb-1.5 block text-[13px] font-medium text-ink-2"
                >
                  Audience
                </label>
                <select id="audience" className={selectClass} {...register("audience")}>
                  <option value="EVERYONE">Everyone</option>
                  <option value="DEPARTMENT">A department</option>
                  <option value="SPECIFIC_EMPLOYEES">Selected employees</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="priority"
                  className="mb-1.5 block text-[13px] font-medium text-ink-2"
                >
                  Priority
                </label>
                <select id="priority" className={selectClass} {...register("priority")}>
                  <option value="LOW">Low</option>
                  <option value="NORMAL">Normal</option>
                  <option value="HIGH">High</option>
                  <option value="URGENT">Urgent</option>
                </select>
                {priority === "URGENT" && (
                  <p className="mt-1 text-[11px] text-warning-ink">
                    Urgent notices also send an email to everyone in the audience.
                  </p>
                )}
              </div>
            </div>

            {audience === "DEPARTMENT" && (
              <div>
                <label
                  htmlFor="departmentId"
                  className="mb-1.5 block text-[13px] font-medium text-ink-2"
                >
                  Department <span className="text-critical-ink">*</span>
                </label>
                <select id="departmentId" className={selectClass} {...register("departmentId")}>
                  <option value="">Select…</option>
                  {departments?.map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name} ({department.employeeCount ?? 0})
                    </option>
                  ))}
                </select>
                {errors.departmentId && (
                  <p className="mt-1 text-xs text-critical-ink">{errors.departmentId.message}</p>
                )}
              </div>
            )}

            {audience === "SPECIFIC_EMPLOYEES" && (
              <div>
                <p className="mb-1.5 text-[13px] font-medium text-ink-2">
                  Employees <span className="text-critical-ink">*</span>
                  {selected.length > 0 && (
                    <Badge variant="brand" className="ml-2">
                      {selected.length} selected
                    </Badge>
                  )}
                </p>
                <div className="max-h-48 overflow-y-auto rounded-lg border border-line bg-surface-2 p-2">
                  {employees?.items.map((employee) => (
                    <label
                      key={employee.id}
                      className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-[13px] hover:bg-surface-3"
                    >
                      <input
                        type="checkbox"
                        className="size-3.5 accent-[var(--brand-strong)]"
                        checked={selected.includes(employee.id)}
                        onChange={(event) =>
                          setSelected((current) =>
                            event.target.checked
                              ? [...current, employee.id]
                              : current.filter((id) => id !== employee.id),
                          )
                        }
                      />
                      <span className="text-ink">{employee.fullName}</span>
                      <span className="text-[11px] text-ink-muted">
                        {employee.department?.name ?? "—"}
                      </span>
                    </label>
                  ))}
                </div>
                {errors.employeeIds && (
                  <p className="mt-1 text-xs text-critical-ink">{errors.employeeIds.message}</p>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="publishAt"
                  className="mb-1.5 block text-[13px] font-medium text-ink-2"
                >
                  Publish at
                </label>
                <Input id="publishAt" type="datetime-local" {...register("publishAt")} />
                <p className="mt-1 text-[11px] text-ink-muted">
                  Leave blank to publish immediately.
                </p>
              </div>
              <div>
                <label
                  htmlFor="expiresAt"
                  className="mb-1.5 block text-[13px] font-medium text-ink-2"
                >
                  Expires at
                </label>
                <Input id="expiresAt" type="datetime-local" {...register("expiresAt")} />
                {errors.expiresAt && (
                  <p className="mt-1 text-xs text-critical-ink">{errors.expiresAt.message}</p>
                )}
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2.5">
              <input
                type="checkbox"
                className="size-4 accent-[var(--brand-strong)]"
                {...register("isPinned")}
              />
              <span className="text-[13px] text-ink-2">Pin to the top of the notice board</span>
            </label>

            {willSchedule && (
              <p className="flex items-start gap-1.5 rounded-lg border border-line bg-info-tint px-3 py-2 text-[11px] text-info">
                <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                Publishing is scheduled — this notice stays hidden until{" "}
                {new Date(publishAt as string).toLocaleString("en-IN")}.
              </p>
            )}

            <div className="flex justify-end gap-2 border-t border-line pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => submit("DRAFT")}
                disabled={mutation.isPending}
              >
                <FileText className="size-4" />
                Save draft
              </Button>
              <Button
                type="button"
                onClick={() => submit("PUBLISHED")}
                disabled={mutation.isPending}
              >
                {mutation.isPending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Send className="size-4" />
                )}
                {willSchedule ? "Schedule" : "Publish now"}
              </Button>
            </div>
          </form>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
