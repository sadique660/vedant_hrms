"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  ArrowLeft,
  Briefcase,
  Clock,
  MapPin,
  Wifi,
  IndianRupee,
  Loader2,
  Send,
  CheckCircle2,
  TriangleAlert,
  Info,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { applyToJob, getPublicJob } from "@/services/recruitment.service";
import { getErrorMessage } from "@/lib/api";
import { formatCurrencyCompact, humanizeEnum } from "@/lib/format";

/**
 * Optional number fields stay strings all the way through the form.
 *
 * `z.coerce.number()` turns the "" an untouched input hands back into 0, so a
 * candidate who skipped "notice period" would reach HR looking like an
 * immediate joiner. Blank has to stay blank, so the conversion happens once, on
 * submit, in `toNumber`.
 */
const numeric = (message: string, max: number) =>
  z
    .string()
    .trim()
    .refine(
      (value) => value === "" || (Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= max),
      message,
    )
    .optional();

const toNumber = (value: string | undefined) =>
  value === undefined || value.trim() === "" ? undefined : Number(value);

const schema = z.object({
  firstName: z.string().trim().min(1, "First name is required").max(80),
  lastName: z.string().trim().min(1, "Last name is required").max(80),
  email: z.string().trim().min(1, "Email is required").email("Enter a valid email"),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[\d\s-]{7,20}$/, "Enter a valid phone number"),
  resumeUrl: z.string().trim().url("Enter a valid link to your CV").optional().or(z.literal("")),
  linkedinUrl: z.string().trim().url("Enter a valid LinkedIn URL").optional().or(z.literal("")),
  currentCompany: z.string().trim().max(160).optional().or(z.literal("")),
  totalExperienceYears: numeric("Enter a number between 0 and 60", 60),
  expectedCtc: numeric("Enter a valid amount", 100_000_000),
  noticePeriodDays: numeric("Enter a number of days between 0 and 365", 365),
  coverLetter: z.string().trim().max(5000).optional().or(z.literal("")),
});

type FormValues = z.infer<typeof schema>;

function Field({
  label,
  htmlFor,
  error,
  required,
  hint,
  children,
  className,
}: {
  label: string;
  htmlFor: string;
  error?: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="mb-1.5 block text-[13px] font-medium text-ink-2">
        {label}
        {required && <span className="ml-0.5 text-critical-ink">*</span>}
      </label>
      {children}
      {hint && !error && <p className="mt-1 text-[11px] text-ink-muted">{hint}</p>}
      {error && <p className="mt-1 text-xs text-critical-ink">{error}</p>}
    </div>
  );
}

export default function JobDetailPage() {
  const params = useParams<{ id: string }>();
  const jobId = params.id;
  const [reference, setReference] = React.useState<string | null>(null);

  const { data: job, isLoading, isError, error } = useQuery({
    queryKey: ["careers", "job", jobId],
    queryFn: () => getPublicJob(jobId),
    enabled: Boolean(jobId),
    retry: false,
  });

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  const apply = useMutation({
    mutationFn: (values: FormValues) => {
      const clean = <T,>(v: T) => (v === "" || v === undefined ? undefined : v);
      return applyToJob(jobId, {
        firstName: values.firstName,
        lastName: values.lastName,
        email: values.email,
        phone: values.phone,
        resumeUrl: clean(values.resumeUrl),
        linkedinUrl: clean(values.linkedinUrl),
        currentCompany: clean(values.currentCompany),
        totalExperienceYears: toNumber(values.totalExperienceYears),
        expectedCtc: toNumber(values.expectedCtc),
        noticePeriodDays: toNumber(values.noticePeriodDays),
        coverLetter: clean(values.coverLetter),
      });
    },
    onSuccess: (result) => setReference(result.applicationCode),
  });

  const shell = (children: React.ReactNode) => (
    <div className="min-h-dvh bg-plane">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-5 py-4">
          <Logo height={30} priority />
          <Button variant="outline" size="sm" asChild>
            <Link href="/careers">All roles</Link>
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-8">{children}</main>
    </div>
  );

  if (isLoading) {
    return shell(
      <div className="space-y-4">
        <Skeleton className="h-[180px] rounded-card" />
        <Skeleton className="h-[320px] rounded-card" />
      </div>,
    );
  }

  if (isError || !job) {
    return shell(
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
          <span className="grid size-11 place-items-center rounded-full bg-critical-tint text-critical-ink">
            <TriangleAlert className="size-5" />
          </span>
          <p className="text-sm font-semibold text-ink">This role is no longer open</p>
          <p className="max-w-sm text-xs text-ink-muted">{getErrorMessage(error)}</p>
          <Button size="sm" variant="outline" asChild className="mt-1">
            <Link href="/careers">See other roles</Link>
          </Button>
        </CardContent>
      </Card>,
    );
  }

  // Success — show the reference and stop, so nobody submits twice.
  if (reference) {
    return shell(
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
          <span className="grid size-12 place-items-center rounded-full bg-good-tint text-good-ink">
            <CheckCircle2 className="size-6" />
          </span>
          <h1 className="text-lg font-semibold text-ink">Application received</h1>
          <p className="max-w-md text-sm text-ink-2">
            Thanks for applying for <strong>{job.title}</strong>. Our team reads every application
            and will be in touch if there&apos;s a fit.
          </p>
          <div className="mt-2 rounded-lg border border-line bg-surface-2 px-5 py-3">
            <p className="text-[11px] uppercase tracking-wider text-ink-muted">Your reference</p>
            <p className="mt-0.5 font-mono text-lg font-semibold text-ink">{reference}</p>
          </div>
          <Button variant="outline" size="sm" asChild className="mt-2">
            <Link href="/careers">Browse other roles</Link>
          </Button>
        </CardContent>
      </Card>,
    );
  }

  return shell(
    <>
      <Button variant="ghost" size="sm" asChild className="-ml-2 mb-3">
        <Link href="/careers">
          <ArrowLeft className="size-3.5" />
          All roles
        </Link>
      </Button>

      <Card className="mb-4">
        <CardContent className="pt-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold tracking-tight text-ink">{job.title}</h1>
              <p className="mt-1 font-mono text-[11px] text-ink-muted">{job.code}</p>
            </div>
            <Badge variant="brand">
              {job.openingsRemaining} opening{job.openingsRemaining === 1 ? "" : "s"}
            </Badge>
          </div>

          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 border-t border-line pt-4 text-xs text-ink-2">
            {job.department && (
              <span className="flex items-center gap-1.5">
                <Briefcase className="size-3.5 text-ink-muted" aria-hidden />
                {job.department.name}
              </span>
            )}
            <span className="flex items-center gap-1.5">
              <Clock className="size-3.5 text-ink-muted" aria-hidden />
              {humanizeEnum(job.employmentType)}
            </span>
            {job.isRemote ? (
              <span className="flex items-center gap-1.5">
                <Wifi className="size-3.5 text-ink-muted" aria-hidden />
                Remote
              </span>
            ) : (
              job.officeLocation && (
                <span className="flex items-center gap-1.5">
                  <MapPin className="size-3.5 text-ink-muted" aria-hidden />
                  {job.officeLocation.city ?? job.officeLocation.name}
                </span>
              )
            )}
            {job.minExperienceYears !== null && (
              <span>
                {job.minExperienceYears}
                {job.maxExperienceYears ? `–${job.maxExperienceYears}` : "+"} years experience
              </span>
            )}
            {job.showSalary && job.minSalary && (
              <span className="flex items-center gap-1.5 font-medium text-brand-deep">
                <IndianRupee className="size-3.5" aria-hidden />
                {formatCurrencyCompact(job.minSalary).replace("₹", "")} –{" "}
                {formatCurrencyCompact(job.maxSalary ?? job.minSalary).replace("₹", "")} per year
              </span>
            )}
          </div>

          <div className="mt-5">
            <h2 className="mb-1.5 text-[13px] font-semibold text-ink">About the role</h2>
            <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-ink-2">
              {job.description}
            </p>
          </div>

          {job.requirements && (
            <div className="mt-5">
              <h2 className="mb-1.5 text-[13px] font-semibold text-ink">What we&apos;re looking for</h2>
              <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-ink-2">
                {job.requirements}
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Apply for this role</CardTitle>
            <p className="mt-0.5 text-xs text-ink-muted">
              Only the first four fields are required.
            </p>
          </div>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleSubmit((v) => apply.mutate(v))} className="space-y-4" noValidate>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="First name" htmlFor="firstName" required error={errors.firstName?.message}>
                <Input id="firstName" {...register("firstName")} />
              </Field>
              <Field label="Last name" htmlFor="lastName" required error={errors.lastName?.message}>
                <Input id="lastName" {...register("lastName")} />
              </Field>
              <Field label="Email" htmlFor="email" required error={errors.email?.message}>
                <Input id="email" type="email" {...register("email")} />
              </Field>
              <Field label="Phone" htmlFor="phone" required error={errors.phone?.message}>
                <Input id="phone" placeholder="+91 98200 00000" {...register("phone")} />
              </Field>
            </div>

            <Field
              label="Link to your CV"
              htmlFor="resumeUrl"
              error={errors.resumeUrl?.message}
              hint="Paste a public link — Google Drive, Dropbox, your own site. File upload isn't available yet."
            >
              <Input id="resumeUrl" placeholder="https://…" {...register("resumeUrl")} />
            </Field>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="LinkedIn" htmlFor="linkedinUrl" error={errors.linkedinUrl?.message}>
                <Input id="linkedinUrl" placeholder="https://linkedin.com/in/…" {...register("linkedinUrl")} />
              </Field>
              <Field label="Current company" htmlFor="currentCompany">
                <Input id="currentCompany" {...register("currentCompany")} />
              </Field>
              <Field
                label="Years of experience"
                htmlFor="totalExperienceYears"
                error={errors.totalExperienceYears?.message}
              >
                <Input id="totalExperienceYears" type="number" step="0.5" min={0} {...register("totalExperienceYears")} />
              </Field>
              <Field
                label="Notice period (days)"
                htmlFor="noticePeriodDays"
                error={errors.noticePeriodDays?.message}
              >
                <Input id="noticePeriodDays" type="number" min={0} {...register("noticePeriodDays")} />
              </Field>
            </div>

            <Field
              label="Expected annual salary (₹)"
              htmlFor="expectedCtc"
              error={errors.expectedCtc?.message}
            >
              <Input id="expectedCtc" type="number" min={0} step={10000} {...register("expectedCtc")} />
            </Field>

            <Field label="Anything else you'd like us to know" htmlFor="coverLetter">
              <textarea
                id="coverLetter"
                rows={5}
                className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none placeholder:text-ink-muted focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25"
                placeholder="A short note about why this role interests you."
                {...register("coverLetter")}
              />
            </Field>

            {apply.isError && (
              <p className="flex items-start gap-1.5 rounded-lg border border-critical/40 bg-critical-tint px-3 py-2 text-xs text-critical-ink">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                {getErrorMessage(apply.error)}
              </p>
            )}

            <p className="flex items-start gap-1.5 text-[11px] text-ink-muted">
              <Info className="mt-0.5 size-3 shrink-0" aria-hidden />
              You can apply once per role. We&apos;ll email a reference number straight away.
            </p>

            <Button type="submit" size="lg" className="w-full" disabled={apply.isPending}>
              {apply.isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Sending…
                </>
              ) : (
                <>
                  <Send className="size-4" />
                  Submit application
                </>
              )}
            </Button>
          </form>
        </CardContent>
      </Card>
    </>,
  );
}
