"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Loader2, X, Send, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { createJob, updateJob, type JobPosting } from "@/services/recruitment.service";
import { listDepartments, listDesignations } from "@/services/employee.service";
import { getErrorMessage } from "@/lib/api";

const selectClass =
  "h-9 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25";

function Field({
  label,
  htmlFor,
  hint,
  children,
  className,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="mb-1.5 block text-[13px] font-medium text-ink-2">
        {label}
      </label>
      {children}
      {hint && <p className="mt-1 text-[11px] text-ink-muted">{hint}</p>}
    </div>
  );
}

export function JobDialog({
  job,
  open,
  onOpenChange,
}: {
  job: JobPosting | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = React.useState({
    title: "",
    summary: "",
    description: "",
    requirements: "",
    departmentId: "",
    designationId: "",
    employmentType: "FULL_TIME",
    isRemote: false,
    openings: 1,
    minExperienceYears: "",
    maxExperienceYears: "",
    minSalary: "",
    maxSalary: "",
    showSalary: false,
    closingDate: "",
  });
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setForm({
      title: job?.title ?? "",
      summary: job?.summary ?? "",
      description: job?.description ?? "",
      requirements: job?.requirements ?? "",
      departmentId: job?.department?.id ?? "",
      designationId: job?.designation?.id ?? "",
      employmentType: job?.employmentType ?? "FULL_TIME",
      isRemote: job?.isRemote ?? false,
      openings: job?.openings ?? 1,
      minExperienceYears: job?.minExperienceYears?.toString() ?? "",
      maxExperienceYears: job?.maxExperienceYears?.toString() ?? "",
      minSalary: job?.minSalary?.toString() ?? "",
      maxSalary: job?.maxSalary?.toString() ?? "",
      showSalary: job?.showSalary ?? false,
      closingDate: job?.closingDate?.slice(0, 10) ?? "",
    });
    setError(null);
  }, [open, job]);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const { data: departments } = useQuery({
    queryKey: ["departments"],
    queryFn: () => listDepartments(),
    enabled: open,
    staleTime: 5 * 60_000,
  });

  const { data: designations } = useQuery({
    queryKey: ["designations", form.departmentId],
    queryFn: () => listDesignations(form.departmentId ? { departmentId: form.departmentId } : {}),
    enabled: open,
    staleTime: 60_000,
  });

  const mutation = useMutation({
    mutationFn: (status: "DRAFT" | "PUBLISHED") => {
      const num = (v: string) => (v === "" ? undefined : Number(v));
      const payload = {
        title: form.title.trim(),
        summary: form.summary.trim() || undefined,
        description: form.description.trim(),
        requirements: form.requirements.trim() || undefined,
        departmentId: form.departmentId || undefined,
        designationId: form.designationId || undefined,
        employmentType: form.employmentType,
        isRemote: form.isRemote,
        openings: Number(form.openings),
        minExperienceYears: num(form.minExperienceYears),
        maxExperienceYears: num(form.maxExperienceYears),
        minSalary: num(form.minSalary),
        maxSalary: num(form.maxSalary),
        showSalary: form.showSalary,
        closingDate: form.closingDate || undefined,
        status,
      };
      return job ? updateJob(job.id, payload) : createJob(payload);
    },
    onSuccess: (saved) => {
      toast.success(
        saved.status === "PUBLISHED"
          ? `"${saved.title}" is live on the careers page`
          : "Saved as a draft",
        {
          description:
            saved.status === "PUBLISHED"
              ? "Candidates can see and apply for it now."
              : "Drafts are not visible to candidates.",
        },
      );
      void queryClient.invalidateQueries({ queryKey: ["recruitment"] });
      void queryClient.invalidateQueries({ queryKey: ["careers"] });
      onOpenChange(false);
    },
    onError: (mutationError) => setError(getErrorMessage(mutationError)),
  });

  const canSave = form.title.trim().length >= 3 && form.description.trim().length >= 20;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px]" />
        <DialogPrimitive.Content className="fixed left-1/2 top-1/2 z-50 max-h-[92dvh] w-[calc(100vw-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-card border border-line bg-surface shadow-[var(--shadow-raised)]">
          <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div>
              <DialogPrimitive.Title className="text-[15px] font-semibold text-ink">
                {job ? "Edit job posting" : "New job posting"}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-0.5 text-xs text-ink-muted">
                Published roles appear on the public careers page immediately.
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close className="rounded-md p-1.5 text-ink-muted transition-colors hover:bg-surface-3 hover:text-ink">
              <X className="size-4" />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          </div>

          <div className="space-y-4 px-5 py-4">
            <Field label="Job title *" htmlFor="job-title">
              <Input
                id="job-title"
                value={form.title}
                onChange={(e) => set("title", e.target.value)}
                placeholder="Senior React Developer"
              />
            </Field>

            <Field
              label="One-line summary"
              htmlFor="job-summary"
              hint="Shown on the careers list under the title"
            >
              <Input
                id="job-summary"
                value={form.summary}
                onChange={(e) => set("summary", e.target.value)}
              />
            </Field>

            <Field label="About the role *" htmlFor="job-desc" hint="At least 20 characters">
              <textarea
                id="job-desc"
                rows={5}
                value={form.description}
                onChange={(e) => set("description", e.target.value)}
                className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25"
              />
            </Field>

            <Field label="What you're looking for" htmlFor="job-req">
              <textarea
                id="job-req"
                rows={4}
                value={form.requirements}
                onChange={(e) => set("requirements", e.target.value)}
                className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25"
              />
            </Field>

            <Separator />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field label="Department" htmlFor="job-dept">
                <select
                  id="job-dept"
                  className={selectClass}
                  value={form.departmentId}
                  onChange={(e) => set("departmentId", e.target.value)}
                >
                  <option value="">Not specified</option>
                  {departments?.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="Designation" htmlFor="job-desig">
                <select
                  id="job-desig"
                  className={selectClass}
                  value={form.designationId}
                  onChange={(e) => set("designationId", e.target.value)}
                >
                  <option value="">Not specified</option>
                  {designations?.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.title}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="Employment type" htmlFor="job-type">
                <select
                  id="job-type"
                  className={selectClass}
                  value={form.employmentType}
                  onChange={(e) => set("employmentType", e.target.value)}
                >
                  <option value="FULL_TIME">Full time</option>
                  <option value="PART_TIME">Part time</option>
                  <option value="CONTRACT">Contract</option>
                  <option value="INTERN">Intern</option>
                  <option value="CONSULTANT">Consultant</option>
                </select>
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Field label="Openings" htmlFor="job-openings">
                <Input
                  id="job-openings"
                  type="number"
                  min={1}
                  value={form.openings}
                  onChange={(e) => set("openings", Number(e.target.value))}
                />
              </Field>
              <Field label="Min experience" htmlFor="job-minexp" hint="Years">
                <Input
                  id="job-minexp"
                  type="number"
                  min={0}
                  value={form.minExperienceYears}
                  onChange={(e) => set("minExperienceYears", e.target.value)}
                />
              </Field>
              <Field label="Max experience" htmlFor="job-maxexp" hint="Years">
                <Input
                  id="job-maxexp"
                  type="number"
                  min={0}
                  value={form.maxExperienceYears}
                  onChange={(e) => set("maxExperienceYears", e.target.value)}
                />
              </Field>
              <Field label="Closes on" htmlFor="job-close">
                <Input
                  id="job-close"
                  type="date"
                  value={form.closingDate}
                  onChange={(e) => set("closingDate", e.target.value)}
                />
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <Field label="Min salary (₹/year)" htmlFor="job-minsal">
                <Input
                  id="job-minsal"
                  type="number"
                  min={0}
                  step={10000}
                  value={form.minSalary}
                  onChange={(e) => set("minSalary", e.target.value)}
                />
              </Field>
              <Field label="Max salary (₹/year)" htmlFor="job-maxsal">
                <Input
                  id="job-maxsal"
                  type="number"
                  min={0}
                  step={10000}
                  value={form.maxSalary}
                  onChange={(e) => set("maxSalary", e.target.value)}
                />
              </Field>
            </div>

            <div className="space-y-2.5">
              <label className="flex cursor-pointer items-center gap-2.5">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--brand-strong)]"
                  checked={form.showSalary}
                  onChange={(e) => set("showSalary", e.target.checked)}
                />
                <span className="text-[13px] text-ink-2">
                  Show the salary range publicly
                  <span className="ml-1 text-[11px] text-ink-muted">
                    (hidden from candidates unless ticked)
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-center gap-2.5">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--brand-strong)]"
                  checked={form.isRemote}
                  onChange={(e) => set("isRemote", e.target.checked)}
                />
                <span className="text-[13px] text-ink-2">This role can be done remotely</span>
              </label>
            </div>

            {error && (
              <p className="rounded-lg border border-critical/40 bg-critical-tint px-3 py-2 text-xs text-critical-ink">
                {error}
              </p>
            )}
          </div>

          <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-4">
            <DialogPrimitive.Close asChild>
              <Button variant="outline">Cancel</Button>
            </DialogPrimitive.Close>
            <Button
              variant="outline"
              disabled={!canSave || mutation.isPending}
              onClick={() => mutation.mutate("DRAFT")}
            >
              <FileText className="size-4" />
              Save draft
            </Button>
            <Button
              disabled={!canSave || mutation.isPending}
              onClick={() => mutation.mutate("PUBLISHED")}
            >
              {mutation.isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Send className="size-4" />
              )}
              Publish
            </Button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
