"use client";

import * as React from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Briefcase,
  Plus,
  Users,
  CalendarClock,
  Inbox,
  Search,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Trash2,
  ExternalLink,
  MapPin,
  Star,
  FileText,
  Globe,
  Loader2,
  TriangleAlert,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { JobDialog } from "@/components/recruitment/job-dialog";
import { CandidatePanel } from "@/components/recruitment/candidate-panel";
import {
  listApplications,
  listJobs,
  deleteJob,
  updateJob,
  getRecruitmentStats,
  APPLICATION_VARIANT,
  JOB_STATUS_VARIANT,
  type ApplicationStatus,
  type JobPosting,
} from "@/services/recruitment.service";
import { getErrorMessage } from "@/lib/api";
import { formatCurrency, formatDate, formatRelative, getInitials, humanizeEnum } from "@/lib/format";
import { useAuthStore } from "@/store/auth.store";

const PAGE_SIZE = 10;

/** Statuses worth a filter chip — the funnel, in the order candidates travel it. */
const FILTERS: Array<{ value: string; label: string }> = [
  { value: "", label: "All" },
  { value: "APPLIED", label: "New" },
  { value: "SHORTLISTED", label: "Shortlisted" },
  { value: "INTERVIEW_SCHEDULED", label: "Interviewing" },
  { value: "INTERVIEWED", label: "Interviewed" },
  { value: "OFFERED", label: "Offered" },
  { value: "HIRED", label: "Hired" },
  { value: "REJECTED", label: "Rejected" },
];

function StatTile({
  icon: Icon,
  label,
  value,
  tone,
}: {
  icon: typeof Users;
  label: string;
  value: number | undefined;
  tone: string;
}) {
  return (
    <Card>
      <CardContent className="flex items-center gap-3 py-4">
        <span className={`grid size-10 shrink-0 place-items-center rounded-full ${tone}`}>
          <Icon className="size-4.5" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="text-xl font-semibold text-ink tabular">{value ?? "—"}</p>
          <p className="truncate text-xs text-ink-muted">{label}</p>
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * A failed fetch must not look like an empty pipeline — "no candidates" and
 * "we couldn't reach the API" would otherwise render identically, and the first
 * reading is the one HR would act on.
 */
function LoadFailure({ what, error }: { what: string; error: unknown }) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
        <span className="grid size-11 place-items-center rounded-full bg-critical-tint text-critical-ink">
          <TriangleAlert className="size-5" />
        </span>
        <p className="text-sm font-semibold text-ink">Couldn&apos;t load {what}</p>
        <p className="max-w-md text-xs text-ink-muted">{getErrorMessage(error)}</p>
        <p className="max-w-md text-[11px] text-ink-muted">
          If recruitment was added after the API started, restart the backend so its routes
          are registered.
        </p>
      </CardContent>
    </Card>
  );
}

export default function ApplicantsPage() {
  const queryClient = useQueryClient();
  const isAdmin = useAuthStore((state) => state.isAdmin());

  const [tab, setTab] = React.useState<"candidates" | "jobs">("candidates");
  const [status, setStatus] = React.useState("");
  const [jobFilter, setJobFilter] = React.useState("");
  const [search, setSearch] = React.useState("");
  const [page, setPage] = React.useState(1);

  const [openApplication, setOpenApplication] = React.useState<string | null>(null);
  const [jobDialog, setJobDialog] = React.useState<{ open: boolean; job: JobPosting | null }>({
    open: false,
    job: null,
  });

  const { data: stats } = useQuery({
    queryKey: ["recruitment", "stats"],
    queryFn: getRecruitmentStats,
    enabled: isAdmin,
  });

  const {
    data: applications,
    isLoading: loadingApplications,
    isError: applicationsFailed,
    error: applicationsError,
  } = useQuery({
    queryKey: ["recruitment", "applications", status, jobFilter, search, page],
    queryFn: () =>
      listApplications({
        page,
        limit: PAGE_SIZE,
        status: status || undefined,
        jobPostingId: jobFilter || undefined,
        search: search || undefined,
      }),
    enabled: isAdmin && tab === "candidates",
    retry: 1,
  });

  const {
    data: jobs,
    isLoading: loadingJobs,
    isError: jobsFailed,
    error: jobsError,
  } = useQuery({
    queryKey: ["recruitment", "jobs"],
    queryFn: () => listJobs({ limit: 100 }),
    enabled: isAdmin,
    retry: 1,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["recruitment"] });
    void queryClient.invalidateQueries({ queryKey: ["careers"] });
    void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  };

  const removeJob = useMutation({
    mutationFn: (id: string) => deleteJob(id),
    onSuccess: () => {
      toast.success("Job posting deleted");
      invalidate();
    },
    onError: (error) => toast.error(getErrorMessage(error), { duration: 7000 }),
  });

  const setJobStatus = useMutation({
    mutationFn: ({ id, next }: { id: string; next: "PUBLISHED" | "CLOSED" | "ON_HOLD" }) =>
      updateJob(id, { status: next }),
    onSuccess: (saved) => {
      toast.success(
        saved.status === "PUBLISHED"
          ? `"${saved.title}" is live on the careers page`
          : `"${saved.title}" is no longer accepting applications`,
      );
      invalidate();
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  if (!isAdmin) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
          <span className="grid size-11 place-items-center rounded-full bg-surface-3 text-ink-muted">
            <Inbox className="size-5" />
          </span>
          <p className="text-sm font-semibold text-ink">Not available</p>
          <p className="max-w-sm text-xs text-ink-muted">
            Recruitment is restricted to HR. If you were looking for open roles, the careers page is
            public.
          </p>
          <Button asChild size="sm" variant="outline" className="mt-1">
            <Link href="/careers">Browse open roles</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const counts = applications?.counts ?? {};

  return (
    <div className="flex min-h-full flex-col">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Recruitment</h1>
          <p className="mt-0.5 text-sm text-ink-muted">
            Publish roles, review applications and take candidates through to hire.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" asChild>
            <a href="/careers" target="_blank" rel="noreferrer">
              <Globe className="size-4" />
              Careers page
              <ExternalLink className="size-3" />
            </a>
          </Button>
          <Button onClick={() => setJobDialog({ open: true, job: null })}>
            <Plus className="size-4" />
            Post a job
          </Button>
        </div>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile
          icon={Briefcase}
          label="Open roles"
          value={stats?.openJobs}
          tone="bg-brand-tint text-brand-deep"
        />
        <StatTile
          icon={Users}
          label="In the pipeline"
          value={stats?.activeApplications}
          tone="bg-info-tint text-info"
        />
        <StatTile
          icon={CalendarClock}
          label="Upcoming interviews"
          value={stats?.upcomingInterviews}
          tone="bg-warning-tint text-warning-ink"
        />
        <StatTile
          icon={FileText}
          label="Applications received"
          value={stats?.totalApplications}
          tone="bg-surface-3 text-ink-2"
        />
      </div>

      {/* Tabs */}
      <div className="mb-4 flex gap-1 border-b border-line">
        {(
          [
            ["candidates", "Candidates"],
            ["jobs", "Job postings"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            className={
              tab === value
                ? "-mb-px border-b-2 border-brand px-3 py-2 text-[13px] font-semibold text-brand-deep"
                : "-mb-px border-b-2 border-transparent px-3 py-2 text-[13px] text-ink-2 hover:text-ink"
            }
          >
            {label}
            {value === "jobs" && jobs?.items.length ? ` (${jobs.items.length})` : ""}
          </button>
        ))}
      </div>

      {tab === "candidates" && (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {FILTERS.map((filter) => {
              const count = filter.value
                ? counts[filter.value as ApplicationStatus]
                : Object.values(counts).reduce((sum, n) => sum + (n ?? 0), 0);
              return (
                <button
                  key={filter.value || "all"}
                  type="button"
                  onClick={() => {
                    setStatus(filter.value);
                    setPage(1);
                  }}
                  className={
                    status === filter.value
                      ? "rounded-lg border border-brand bg-brand-tint px-3 py-1.5 text-xs font-medium text-brand-deep"
                      : "rounded-lg border border-line bg-surface px-3 py-1.5 text-xs text-ink-2 hover:bg-surface-2"
                  }
                >
                  {filter.label}
                  {count ? ` (${count})` : ""}
                </button>
              );
            })}
          </div>

          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="relative min-w-[13rem] flex-1 sm:max-w-xs">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-ink-muted"
                aria-hidden
              />
              <Input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                placeholder="Name, email or reference"
                aria-label="Search candidates"
                className="h-8 pl-8 text-xs"
              />
            </div>

            <select
              value={jobFilter}
              onChange={(event) => {
                setJobFilter(event.target.value);
                setPage(1);
              }}
              aria-label="Filter by job"
              className="h-8 rounded-lg border border-line bg-surface px-2.5 text-xs text-ink-2 outline-none focus-visible:border-brand"
            >
              <option value="">All roles</option>
              {jobs?.items.map((job) => (
                <option key={job.id} value={job.id}>
                  {job.title}
                </option>
              ))}
            </select>
          </div>

          {loadingApplications && (
            <div className="space-y-2.5">
              {Array.from({ length: 5 }).map((_, index) => (
                <Skeleton key={index} className="h-[86px] rounded-card" />
              ))}
            </div>
          )}

          {applicationsFailed && <LoadFailure what="candidates" error={applicationsError} />}

          {!loadingApplications && !applicationsFailed && applications?.items.length === 0 && (
            <Card>
              <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
                <span className="grid size-11 place-items-center rounded-full bg-surface-3 text-ink-muted">
                  <Users className="size-5" />
                </span>
                <p className="text-sm font-semibold text-ink">No candidates here</p>
                <p className="max-w-sm text-xs text-ink-muted">
                  {status || search || jobFilter
                    ? "Nothing matches these filters."
                    : "Applications from the careers page will land here."}
                </p>
              </CardContent>
            </Card>
          )}

          <div className="space-y-2.5">
            {applications?.items.map((application) => (
              <button
                key={application.id}
                type="button"
                onClick={() => setOpenApplication(application.id)}
                className="w-full rounded-card border border-line bg-surface px-4 py-3 text-left transition-colors hover:border-brand hover:bg-surface-2"
              >
                <div className="flex flex-wrap items-center gap-3">
                  <Avatar className="size-10">
                    <AvatarFallback>{getInitials(application.fullName)}</AvatarFallback>
                  </Avatar>

                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-[15px] font-semibold text-ink">
                      <span className="truncate">{application.fullName}</span>
                      {application.rating ? (
                        <span className="flex shrink-0 items-center gap-0.5 text-warning-ink">
                          {Array.from({ length: application.rating }).map((_, index) => (
                            <Star key={index} className="size-3 fill-current" aria-hidden />
                          ))}
                        </span>
                      ) : null}
                    </p>
                    <p className="truncate text-xs text-ink-muted">
                      {application.applicationCode} · {application.jobPosting.title}
                      {application.currentCompany ? ` · ${application.currentCompany}` : ""}
                    </p>
                  </div>

                  <div className="hidden text-right sm:block">
                    <p className="text-[13px] text-ink-2 tabular">
                      {application.totalExperienceYears !== null
                        ? `${application.totalExperienceYears} ${
                            application.totalExperienceYears === 1 ? "yr" : "yrs"
                          } exp`
                        : "Experience n/a"}
                    </p>
                    <p className="text-[11px] text-ink-muted tabular">
                      {application.expectedCtc
                        ? `Expects ${formatCurrency(application.expectedCtc)}`
                        : "No expectation given"}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Badge variant={APPLICATION_VARIANT[application.status]}>
                      {humanizeEnum(application.status)}
                    </Badge>
                    <span className="text-[11px] text-ink-muted">
                      {formatRelative(application.appliedAt)}
                    </span>
                  </div>
                </div>
              </button>
            ))}
          </div>

          {applications?.meta && applications.meta.totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between">
              <p className="text-xs text-ink-muted tabular">
                Page {applications.meta.page} of {applications.meta.totalPages} ·{" "}
                {applications.meta.total} total
              </p>
              <div className="flex gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!applications.meta.hasPreviousPage}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  <ChevronLeft className="size-3.5" />
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!applications.meta.hasNextPage}
                  onClick={() => setPage((current) => current + 1)}
                >
                  Next
                  <ChevronRight className="size-3.5" />
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {tab === "jobs" && (
        <>
          {loadingJobs && (
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, index) => (
                <Skeleton key={index} className="h-[124px] rounded-card" />
              ))}
            </div>
          )}

          {jobsFailed && <LoadFailure what="job postings" error={jobsError} />}

          {!loadingJobs && !jobsFailed && jobs?.items.length === 0 && (
            <Card>
              <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
                <span className="grid size-11 place-items-center rounded-full bg-brand-tint text-brand-deep">
                  <Briefcase className="size-5" />
                </span>
                <p className="text-sm font-semibold text-ink">No job postings yet</p>
                <p className="max-w-sm text-xs text-ink-muted">
                  Publish a role and it appears on the careers page and the sign-in screen
                  straight away.
                </p>
                <Button size="sm" className="mt-1" onClick={() => setJobDialog({ open: true, job: null })}>
                  <Plus className="size-4" />
                  Post a job
                </Button>
              </CardContent>
            </Card>
          )}

          <div className="space-y-3">
            {jobs?.items.map((job) => (
              <Card key={job.id}>
                <CardContent className="py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="text-[15px] font-semibold text-ink">{job.title}</span>
                        <Badge variant={JOB_STATUS_VARIANT[job.status]}>
                          {humanizeEnum(job.status)}
                        </Badge>
                        {job.isRemote && <Badge variant="outline">Remote</Badge>}
                      </p>
                      <p className="mt-0.5 text-xs text-ink-muted">
                        {job.code}
                        {job.department ? ` · ${job.department.name}` : ""}
                        {job.designation ? ` · ${job.designation.title}` : ""}
                        {job.officeLocation?.city ? ` · ${job.officeLocation.city}` : ""}
                      </p>
                      {job.summary && (
                        <p className="mt-1.5 max-w-2xl text-[13px] text-ink-2">{job.summary}</p>
                      )}
                    </div>

                    <div className="flex shrink-0 gap-1.5">
                      {job.status === "PUBLISHED" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={setJobStatus.isPending}
                          onClick={() => setJobStatus.mutate({ id: job.id, next: "CLOSED" })}
                        >
                          Close
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={setJobStatus.isPending}
                          onClick={() => setJobStatus.mutate({ id: job.id, next: "PUBLISHED" })}
                        >
                          {setJobStatus.isPending ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : null}
                          Publish
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Edit ${job.title}`}
                        onClick={() => setJobDialog({ open: true, job })}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      {/* Only ever offered when nobody has applied — the API refuses otherwise. */}
                      {!job.applicationCount && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-critical-ink"
                          aria-label={`Delete ${job.title}`}
                          onClick={() => removeJob.mutate(job.id)}
                          disabled={removeJob.isPending}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-line bg-surface-2 px-3 py-2.5 text-[12px]">
                    <span className="text-ink-2 tabular">
                      <strong className="text-ink">
                        {job.filledCount}/{job.openings}
                      </strong>{" "}
                      filled
                    </span>
                    <button
                      type="button"
                      className="text-brand-strong hover:underline tabular"
                      onClick={() => {
                        setJobFilter(job.id);
                        setStatus("");
                        setPage(1);
                        setTab("candidates");
                      }}
                    >
                      {job.applicationCount ?? 0} application
                      {job.applicationCount === 1 ? "" : "s"}
                    </button>
                    {job.showSalary && job.minSalary && job.maxSalary && (
                      <span className="text-ink-2 tabular">
                        {formatCurrency(job.minSalary)} – {formatCurrency(job.maxSalary)}
                      </span>
                    )}
                    {job.closingDate && (
                      <span className="text-ink-muted">Closes {formatDate(job.closingDate)}</span>
                    )}
                    {job.status === "PUBLISHED" && (
                      <a
                        href={`/careers/${job.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="ml-auto flex items-center gap-1 font-medium text-brand-strong hover:underline"
                      >
                        <MapPin className="size-3" aria-hidden />
                        View public listing
                      </a>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      )}

      <JobDialog
        job={jobDialog.job}
        open={jobDialog.open}
        onOpenChange={(open) => setJobDialog((current) => ({ ...current, open }))}
      />

      <CandidatePanel
        applicationId={openApplication}
        onClose={() => setOpenApplication(null)}
      />
    </div>
  );
}
