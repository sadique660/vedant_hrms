"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
  X,
  FileText,
  Link2,
  Mail,
  Phone,
  Building2,
  Star,
  CalendarPlus,
  ThumbsUp,
  ThumbsDown,
  UserCheck,
  Loader2,
  Video,
  MapPin,
  MailWarning,
  CheckCircle2,
  Clock,
  TriangleAlert,
  Copy,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import {
  getApplication,
  shortlistApplication,
  rejectApplication,
  offerApplication,
  scheduleInterview,
  recordInterviewOutcome,
  hireApplicant,
  APPLICATION_VARIANT,
  isClosed,
} from "@/services/recruitment.service";
import { getErrorMessage } from "@/lib/api";
import { formatCurrency, formatDate, formatRelative, humanizeEnum } from "@/lib/format";
import { cn } from "@/lib/utils";

const selectClass =
  "h-9 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25";

type Action = null | "interview" | "reject" | "hire";

export function CandidatePanel({
  applicationId,
  onClose,
}: {
  applicationId: string | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [action, setAction] = React.useState<Action>(null);
  const [tempPassword, setTempPassword] = React.useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["recruitment", "application", applicationId],
    queryFn: () => getApplication(applicationId as string),
    enabled: Boolean(applicationId),
  });

  React.useEffect(() => {
    setAction(null);
    setTempPassword(null);
  }, [applicationId]);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["recruitment"] });
    void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    void queryClient.invalidateQueries({ queryKey: ["careers"] });
  };

  /* --- Mutations ---------------------------------------------------------- */

  const shortlist = useMutation({
    mutationFn: (rating: number) => shortlistApplication(applicationId as string, { rating }),
    onSuccess: () => {
      toast.success("Candidate shortlisted");
      refresh();
    },
    onError: (e) => toast.error(getErrorMessage(e), { duration: 6000 }),
  });

  const [interviewForm, setInterviewForm] = React.useState({
    round: 1,
    scheduledAt: "",
    durationMinutes: 45,
    mode: "VIDEO" as "VIDEO" | "IN_PERSON" | "PHONE",
    meetingLink: "",
    location: "",
    interviewers: "",
    notifyCandidate: true,
  });

  const schedule = useMutation({
    mutationFn: () =>
      scheduleInterview(applicationId as string, {
        round: Number(interviewForm.round),
        scheduledAt: new Date(interviewForm.scheduledAt).toISOString(),
        durationMinutes: Number(interviewForm.durationMinutes),
        mode: interviewForm.mode,
        meetingLink: interviewForm.meetingLink || undefined,
        location: interviewForm.location || undefined,
        interviewers: interviewForm.interviewers || undefined,
        notifyCandidate: interviewForm.notifyCandidate,
      }),
    onSuccess: (result) => {
      // Say plainly whether the candidate was actually told.
      if (result.emailSent) {
        toast.success("Interview scheduled", {
          description: `Invitation emailed to ${result.candidateEmail}.`,
        });
      } else {
        toast.warning("Interview scheduled — candidate NOT emailed", {
          description:
            result.emailReason === "MAIL_DISABLED"
              ? "Email is switched off on this server. Contact them yourself."
              : `Email failed: ${result.emailReason}`,
          duration: 9000,
        });
      }
      setAction(null);
      refresh();
    },
    onError: (e) => toast.error(getErrorMessage(e), { duration: 7000 }),
  });

  const [rejectReason, setRejectReason] = React.useState("");
  const [notifyOnReject, setNotifyOnReject] = React.useState(true);

  const reject = useMutation({
    mutationFn: () =>
      rejectApplication(applicationId as string, {
        rejectionReason: rejectReason,
        notifyCandidate: notifyOnReject,
      }),
    onSuccess: (result) => {
      toast.success(
        result.emailSent ? "Rejected and candidate notified" : "Rejected — candidate NOT emailed",
      );
      setAction(null);
      setRejectReason("");
      refresh();
    },
    onError: (e) => toast.error(getErrorMessage(e), { duration: 7000 }),
  });

  const [hireForm, setHireForm] = React.useState({
    dateOfJoining: "",
    workEmail: "",
    annualCtc: "",
  });

  const hire = useMutation({
    mutationFn: () =>
      hireApplicant(applicationId as string, {
        dateOfJoining: hireForm.dateOfJoining,
        workEmail: hireForm.workEmail.trim(),
        annualCtc: hireForm.annualCtc ? Number(hireForm.annualCtc) : undefined,
        createLogin: true,
        sendWelcomeEmail: true,
        notifyCandidate: true,
      }),
    onSuccess: (result) => {
      toast.success(`Hired — employee ${result.employee.employeeCode} created`, {
        description: `${result.openingsRemaining} opening(s) left on this role.`,
      });
      if (result.temporaryPassword) setTempPassword(result.temporaryPassword);
      setAction(null);
      refresh();
    },
    onError: (e) => toast.error(getErrorMessage(e), { duration: 8000 }),
  });

  const outcome = useMutation({
    mutationFn: ({ id, value }: { id: string; value: "PASSED" | "FAILED" | "NO_SHOW" }) =>
      recordInterviewOutcome(id, { outcome: value }),
    onSuccess: () => {
      toast.success("Outcome recorded");
      refresh();
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  });

  const offer = useMutation({
    mutationFn: () => offerApplication(applicationId as string),
    onSuccess: (result) => {
      toast.success(
        result.emailSent ? "Offer sent to the candidate" : "Offer recorded — candidate NOT emailed",
      );
      refresh();
    },
    onError: (e) => toast.error(getErrorMessage(e), { duration: 7000 }),
  });

  /* --- Render -------------------------------------------------------------- */

  const closed = data ? isClosed(data.status) : false;

  return (
    <DialogPrimitive.Root open={Boolean(applicationId)} onOpenChange={(o) => !o && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px]" />
        <DialogPrimitive.Content className="fixed right-0 top-0 z-50 flex h-dvh w-[calc(100vw-1rem)] max-w-xl flex-col border-l border-line bg-surface shadow-[var(--shadow-raised)]">
          <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
            <div className="min-w-0">
              <DialogPrimitive.Title className="truncate text-[15px] font-semibold text-ink">
                {data ? data.fullName : "Candidate"}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-0.5 truncate text-xs text-ink-muted">
                {data ? `${data.applicationCode} · ${data.jobPosting.title}` : "Loading…"}
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close className="rounded-md p-1.5 text-ink-muted transition-colors hover:bg-surface-3 hover:text-ink">
              <X className="size-4" />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            {isLoading && <Skeleton className="h-64 w-full" />}

            {data && (
              <>
                <div className="mb-4 flex flex-wrap items-center gap-2">
                  <Badge variant={APPLICATION_VARIANT[data.status]}>
                    {humanizeEnum(data.status)}
                  </Badge>
                  {data.rating && (
                    <span className="flex items-center gap-0.5 text-[11px] text-warning-ink">
                      {Array.from({ length: data.rating }).map((_, i) => (
                        <Star key={i} className="size-3 fill-current" aria-hidden />
                      ))}
                    </span>
                  )}
                  <span className="text-[11px] text-ink-muted">
                    Applied {formatRelative(data.appliedAt)} · {humanizeEnum(data.source)}
                  </span>
                  {data.hiredEmployee && (
                    <Badge variant="good">
                      <UserCheck className="size-3" aria-hidden />
                      {data.hiredEmployee.employeeCode}
                    </Badge>
                  )}
                </div>

                {/* Temp password shown once after a hire */}
                {tempPassword && (
                  <div className="mb-4 rounded-lg border border-good/40 bg-good-tint p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-good-ink">
                      Temporary password — shown once
                    </p>
                    <div className="mt-1 flex items-center gap-2">
                      <code className="flex-1 select-all font-mono text-sm text-ink">
                        {tempPassword}
                      </code>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          void navigator.clipboard.writeText(tempPassword);
                          toast.success("Copied");
                        }}
                      >
                        <Copy className="size-3.5" />
                      </Button>
                    </div>
                    <p className="mt-1 text-[11px] text-ink-2">
                      The welcome email did not go out, so pass this on yourself.
                    </p>
                  </div>
                )}

                {/* Contact */}
                <dl className="grid grid-cols-1 gap-2.5 text-[13px] sm:grid-cols-2">
                  <div className="flex items-center gap-2">
                    <Mail className="size-3.5 shrink-0 text-ink-muted" aria-hidden />
                    <a href={`mailto:${data.email}`} className="truncate text-ink hover:underline">
                      {data.email}
                    </a>
                  </div>
                  <div className="flex items-center gap-2">
                    <Phone className="size-3.5 shrink-0 text-ink-muted" aria-hidden />
                    <a href={`tel:${data.phone}`} className="text-ink hover:underline">
                      {data.phone}
                    </a>
                  </div>
                  {data.currentCompany && (
                    <div className="flex items-center gap-2">
                      <Building2 className="size-3.5 shrink-0 text-ink-muted" aria-hidden />
                      <span className="truncate text-ink">{data.currentCompany}</span>
                    </div>
                  )}
                  {data.linkedinUrl && (
                    <div className="flex items-center gap-2">
                      <Link2 className="size-3.5 shrink-0 text-ink-muted" aria-hidden />
                      <a
                        href={data.linkedinUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="truncate text-brand-strong hover:underline"
                      >
                        LinkedIn profile
                      </a>
                    </div>
                  )}
                </dl>

                {/* CV */}
                <div className="mt-4">
                  {data.resumeUrl ? (
                    <Button asChild variant="outline" size="sm">
                      <a href={data.resumeUrl} target="_blank" rel="noreferrer">
                        <FileText className="size-3.5" />
                        Open CV
                      </a>
                    </Button>
                  ) : (
                    <p className="flex items-center gap-1.5 text-[11px] text-warning-ink">
                      <TriangleAlert className="size-3" aria-hidden />
                      No CV link provided
                    </p>
                  )}
                </div>

                <Separator className="my-4" />

                <dl className="grid grid-cols-2 gap-3 text-[13px] sm:grid-cols-4">
                  <div>
                    <dt className="text-[11px] text-ink-muted">Experience</dt>
                    <dd className="text-ink tabular">
                      {data.totalExperienceYears !== null
                        ? `${data.totalExperienceYears} ${data.totalExperienceYears === 1 ? "yr" : "yrs"}`
                        : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-ink-muted">Current CTC</dt>
                    <dd className="text-ink tabular">
                      {data.currentCtc ? formatCurrency(data.currentCtc) : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-ink-muted">Expected</dt>
                    <dd className="text-ink tabular">
                      {data.expectedCtc ? formatCurrency(data.expectedCtc) : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-ink-muted">Notice</dt>
                    <dd className="text-ink tabular">
                      {data.noticePeriodDays !== null
                        ? `${data.noticePeriodDays} ${data.noticePeriodDays === 1 ? "day" : "days"}`
                        : "—"}
                    </dd>
                  </div>
                </dl>

                {data.coverLetter && (
                  <>
                    <Separator className="my-4" />
                    <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      Cover note
                    </p>
                    <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-ink-2">
                      {data.coverLetter}
                    </p>
                  </>
                )}

                {/* Interviews */}
                {data.interviews.length > 0 && (
                  <>
                    <Separator className="my-4" />
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      Interviews
                    </p>
                    <ul className="space-y-2">
                      {data.interviews.map((iv) => (
                        <li key={iv.id} className="rounded-lg border border-line bg-surface-2 p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[13px] font-medium text-ink">
                              Round {iv.round}
                              {iv.title ? ` · ${iv.title}` : ""}
                            </span>
                            <Badge
                              variant={
                                iv.outcome === "PASSED"
                                  ? "good"
                                  : iv.outcome === "PENDING"
                                    ? "warning"
                                    : "critical"
                              }
                            >
                              {humanizeEnum(iv.outcome)}
                            </Badge>
                          </div>
                          <p className="mt-1 flex flex-wrap items-center gap-x-3 text-[11px] text-ink-muted">
                            <span className="flex items-center gap-1">
                              <Clock className="size-3" aria-hidden />
                              {new Date(iv.scheduledAt).toLocaleString("en-IN")}
                            </span>
                            <span className="flex items-center gap-1">
                              {iv.mode === "VIDEO" ? (
                                <Video className="size-3" aria-hidden />
                              ) : (
                                <MapPin className="size-3" aria-hidden />
                              )}
                              {humanizeEnum(iv.mode)}
                            </span>
                            <span
                              className={cn(
                                "flex items-center gap-1",
                                iv.invitationSentAt ? "text-good-ink" : "text-warning-ink",
                              )}
                            >
                              {iv.invitationSentAt ? (
                                <>
                                  <CheckCircle2 className="size-3" aria-hidden />
                                  Invite sent
                                </>
                              ) : (
                                <>
                                  <MailWarning className="size-3" aria-hidden />
                                  Not emailed
                                </>
                              )}
                            </span>
                          </p>
                          {(iv.interviewers || iv.meetingLink || iv.location) && (
                            <p className="mt-1 flex flex-wrap items-center gap-x-3 text-[11px] text-ink-2">
                              {iv.interviewers && <span>Panel: {iv.interviewers}</span>}
                              {iv.meetingLink && (
                                <a
                                  href={iv.meetingLink}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-brand-strong hover:underline"
                                >
                                  Join link
                                </a>
                              )}
                              {iv.location && <span>{iv.location}</span>}
                            </p>
                          )}
                          {iv.feedback && (
                            <p className="mt-1.5 text-[12px] text-ink-2">{iv.feedback}</p>
                          )}

                          {iv.outcome === "PENDING" && !closed && (
                            <div className="mt-2 flex gap-1.5">
                              {(["PASSED", "FAILED", "NO_SHOW"] as const).map((value) => (
                                <Button
                                  key={value}
                                  size="sm"
                                  variant="outline"
                                  disabled={outcome.isPending}
                                  onClick={() => outcome.mutate({ id: iv.id, value })}
                                >
                                  {humanizeEnum(value)}
                                </Button>
                              ))}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </>
                )}

                {data.rejectionReason && (
                  <p className="mt-4 rounded-lg border border-critical/40 bg-critical-tint p-3 text-[12px] text-critical-ink">
                    <strong>Rejected:</strong> {data.rejectionReason}
                  </p>
                )}

                {/* --- Action forms --- */}
                {action === "interview" && (
                  <div className="mt-4 rounded-lg border border-line bg-surface-2 p-4">
                    <p className="mb-3 text-[13px] font-semibold text-ink">Schedule an interview</p>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="iv-round" className="mb-1 block text-[11px] text-ink-2">Round</label>
                        <Input id="iv-round" type="number" min={1} value={interviewForm.round}
                          onChange={(e) => setInterviewForm((f) => ({ ...f, round: Number(e.target.value) }))} />
                      </div>
                      <div>
                        <label htmlFor="iv-when" className="mb-1 block text-[11px] text-ink-2">When *</label>
                        <Input id="iv-when" type="datetime-local" value={interviewForm.scheduledAt}
                          onChange={(e) => setInterviewForm((f) => ({ ...f, scheduledAt: e.target.value }))} />
                      </div>
                      <div>
                        <label htmlFor="iv-dur" className="mb-1 block text-[11px] text-ink-2">Minutes</label>
                        <Input id="iv-dur" type="number" min={5} value={interviewForm.durationMinutes}
                          onChange={(e) => setInterviewForm((f) => ({ ...f, durationMinutes: Number(e.target.value) }))} />
                      </div>
                      <div>
                        <label htmlFor="iv-mode" className="mb-1 block text-[11px] text-ink-2">Format</label>
                        <select id="iv-mode" className={selectClass} value={interviewForm.mode}
                          onChange={(e) => setInterviewForm((f) => ({ ...f, mode: e.target.value as typeof f.mode }))}>
                          <option value="VIDEO">Video call</option>
                          <option value="IN_PERSON">In person</option>
                          <option value="PHONE">Phone</option>
                        </select>
                      </div>
                    </div>

                    {interviewForm.mode === "VIDEO" && (
                      <div className="mt-3">
                        <label htmlFor="iv-link" className="mb-1 block text-[11px] text-ink-2">Meeting link *</label>
                        <Input id="iv-link" placeholder="https://meet…" value={interviewForm.meetingLink}
                          onChange={(e) => setInterviewForm((f) => ({ ...f, meetingLink: e.target.value }))} />
                      </div>
                    )}
                    {interviewForm.mode === "IN_PERSON" && (
                      <div className="mt-3">
                        <label htmlFor="iv-loc" className="mb-1 block text-[11px] text-ink-2">Location *</label>
                        <Input id="iv-loc" value={interviewForm.location}
                          onChange={(e) => setInterviewForm((f) => ({ ...f, location: e.target.value }))} />
                      </div>
                    )}

                    <div className="mt-3">
                      <label htmlFor="iv-panel" className="mb-1 block text-[11px] text-ink-2">Interviewers</label>
                      <Input id="iv-panel" placeholder="Priya Nair, Rohan Deshmukh" value={interviewForm.interviewers}
                        onChange={(e) => setInterviewForm((f) => ({ ...f, interviewers: e.target.value }))} />
                    </div>

                    <label className="mt-3 flex cursor-pointer items-center gap-2">
                      <input type="checkbox" className="size-4 accent-[var(--brand-strong)]"
                        checked={interviewForm.notifyCandidate}
                        onChange={(e) => setInterviewForm((f) => ({ ...f, notifyCandidate: e.target.checked }))} />
                      <span className="text-[12px] text-ink-2">Email the invitation to {data.email}</span>
                    </label>

                    <div className="mt-3 flex justify-end gap-2">
                      <Button variant="outline" size="sm" onClick={() => setAction(null)}>Cancel</Button>
                      <Button size="sm" disabled={!interviewForm.scheduledAt || schedule.isPending}
                        onClick={() => schedule.mutate()}>
                        {schedule.isPending && <Loader2 className="size-3.5 animate-spin" />}
                        Schedule &amp; invite
                      </Button>
                    </div>
                  </div>
                )}

                {action === "reject" && (
                  <div className="mt-4 rounded-lg border border-line bg-surface-2 p-4">
                    <p className="mb-2 text-[13px] font-semibold text-ink">Reject this candidate</p>
                    <textarea rows={3} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="Why are they not moving forward? At least 5 characters."
                      className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none focus-visible:border-brand" />
                    <label className="mt-2 flex cursor-pointer items-center gap-2">
                      <input type="checkbox" className="size-4 accent-[var(--brand-strong)]"
                        checked={notifyOnReject} onChange={(e) => setNotifyOnReject(e.target.checked)} />
                      <span className="text-[12px] text-ink-2">Email the candidate</span>
                    </label>
                    <div className="mt-3 flex justify-end gap-2">
                      <Button variant="outline" size="sm" onClick={() => setAction(null)}>Cancel</Button>
                      <Button size="sm" variant="destructive"
                        disabled={rejectReason.trim().length < 5 || reject.isPending}
                        onClick={() => reject.mutate()}>
                        {reject.isPending && <Loader2 className="size-3.5 animate-spin" />}
                        Reject
                      </Button>
                    </div>
                  </div>
                )}

                {action === "hire" && (
                  <div className="mt-4 rounded-lg border border-good/40 bg-good-tint p-4">
                    <p className="mb-1 text-[13px] font-semibold text-ink">Hire this candidate</p>
                    <p className="mb-3 text-[11px] text-ink-2">
                      Creates an employee record, a login and this year&apos;s leave balances.
                    </p>
                    <div className="grid grid-cols-1 gap-3">
                      <div>
                        <label htmlFor="hire-doj" className="mb-1 block text-[11px] text-ink-2">Joining date *</label>
                        <Input id="hire-doj" type="date" value={hireForm.dateOfJoining}
                          onChange={(e) => setHireForm((f) => ({ ...f, dateOfJoining: e.target.value }))} />
                      </div>
                      <div>
                        <label htmlFor="hire-email" className="mb-1 block text-[11px] text-ink-2">Work email *</label>
                        <Input id="hire-email" type="email" placeholder="first.last@vedanthr.local"
                          value={hireForm.workEmail}
                          onChange={(e) => setHireForm((f) => ({ ...f, workEmail: e.target.value }))} />
                      </div>
                      <div>
                        <label htmlFor="hire-ctc" className="mb-1 block text-[11px] text-ink-2">Annual CTC (₹)</label>
                        <Input id="hire-ctc" type="number" min={0} step={10000} value={hireForm.annualCtc}
                          onChange={(e) => setHireForm((f) => ({ ...f, annualCtc: e.target.value }))} />
                      </div>
                    </div>
                    <div className="mt-3 flex justify-end gap-2">
                      <Button variant="outline" size="sm" onClick={() => setAction(null)}>Cancel</Button>
                      <Button size="sm"
                        disabled={!hireForm.dateOfJoining || !hireForm.workEmail || hire.isPending}
                        onClick={() => hire.mutate()}>
                        {hire.isPending && <Loader2 className="size-3.5 animate-spin" />}
                        Confirm hire
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/*
            Action bar. Only the moves the pipeline actually allows are offered —
            showing a Hire button on a fresh application would just produce a
            400 from the server.
          */}
          {data && !closed && !action && (
            <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3">
              {data.status === "APPLIED" && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => shortlist.mutate(4)}
                  disabled={shortlist.isPending}
                >
                  {shortlist.isPending ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <ThumbsUp className="size-3.5" />
                  )}
                  Shortlist
                </Button>
              )}

              {data.status !== "OFFERED" && (
                <Button size="sm" variant="outline" onClick={() => setAction("interview")}>
                  <CalendarPlus className="size-3.5" />
                  {data.status === "INTERVIEW_SCHEDULED" || data.status === "INTERVIEWED"
                    ? "Another round"
                    : "Call for interview"}
                </Button>
              )}

              {(data.status === "SHORTLISTED" || data.status === "INTERVIEWED") && (
                <Button size="sm" onClick={() => offer.mutate()} disabled={offer.isPending}>
                  {offer.isPending ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Mail className="size-3.5" />
                  )}
                  Send offer
                </Button>
              )}

              {data.status === "OFFERED" && (
                <Button size="sm" onClick={() => setAction("hire")}>
                  <UserCheck className="size-3.5" />
                  Hire
                </Button>
              )}

              {data.status === "INTERVIEW_SCHEDULED" && (
                <span className="text-[11px] text-ink-muted">
                  Record the round&apos;s outcome above to move on.
                </span>
              )}

              <Button
                size="sm"
                variant="ghost"
                className="ml-auto text-critical-ink"
                onClick={() => setAction("reject")}
              >
                <ThumbsDown className="size-3.5" />
                Reject
              </Button>
            </div>
          )}

          {data && closed && (
            <div className="border-t border-line px-5 py-3">
              <p className="text-[11px] text-ink-muted">
                This application is {humanizeEnum(data.status).toLowerCase()} — no further action is
                possible.
                {data.reviewedAt ? ` Closed ${formatDate(data.reviewedAt)}.` : ""}
              </p>
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
