"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowLeft,
  Mail,
  Phone,
  MapPin,
  Building2,
  CalendarDays,
  Wallet,
  GraduationCap,
  Briefcase,
  ShieldAlert,
  FileText,
  Landmark,
  TriangleAlert,
  RefreshCw,
  Archive,
  ArchiveRestore,
  Pencil,
  KeyRound,
  Navigation,
  Loader2,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import { EmployeeStatusBadge } from "@/components/employees/status-badge";
import { LiveLocation } from "@/components/tracking/live-location";
import {
  archiveEmployee,
  getEmployee,
  getLeaveBalance,
  restoreEmployee,
  resetEmployeePassword,
  updateEmployee,
} from "@/services/employee.service";
import { WORK_MODE_HINT, WORK_MODE_LABEL, type WorkMode } from "@/types";
import { getErrorMessage } from "@/lib/api";
import {
  formatCurrency,
  formatDate,
  getInitials,
  humanizeEnum,
} from "@/lib/format";
import { useAuthStore } from "@/store/auth.store";
import { cn } from "@/lib/utils";

/* --- Small presentational helpers ----------------------------------------- */

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-[11px] uppercase tracking-wider text-ink-muted">{label}</dt>
      <dd className="mt-0.5 text-[13px] text-ink">{value || "—"}</dd>
    </div>
  );
}

function SectionCard({
  title,
  icon: Icon,
  children,
  empty,
}: {
  title: string;
  icon: React.ElementType;
  children: React.ReactNode;
  empty?: boolean;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Icon className="size-4 text-ink-muted" aria-hidden />
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {empty ? <p className="py-2 text-xs text-ink-muted">Nothing recorded yet.</p> : children}
      </CardContent>
    </Card>
  );
}

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "employment", label: "Employment" },
  { key: "location", label: "Live location", fieldOnly: true },
  { key: "salary", label: "Salary & Bank" },
  { key: "background", label: "Education & Experience" },
  { key: "leave", label: "Leave" },
  { key: "documents", label: "Documents" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

/**
 * Work mode decides whether this person's check-in is fenced to the office.
 *
 * Editable inline rather than buried in a full edit form: the common case is
 * flipping an existing sales team over to FIELD, and making HR re-submit every
 * field on the employee to do that invites mistakes on unrelated data.
 */
function WorkModeControl({
  employeeId,
  value,
  canEdit,
}: {
  employeeId: string;
  value: WorkMode;
  canEdit: boolean;
}) {
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: (next: WorkMode) => updateEmployee(employeeId, { workMode: next }),
    onSuccess: (_result, next) => {
      toast.success(`Work mode set to ${WORK_MODE_LABEL[next]}`, {
        description: WORK_MODE_HINT[next],
      });
      void queryClient.invalidateQueries({ queryKey: ["employee", employeeId] });
      void queryClient.invalidateQueries({ queryKey: ["employees"] });
      void queryClient.invalidateQueries({ queryKey: ["attendance"] });
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  if (!canEdit) {
    return (
      <div>
        <dt className="text-[11px] uppercase tracking-wider text-ink-muted">Work mode</dt>
        <dd className="mt-0.5 text-[13px] text-ink">{WORK_MODE_LABEL[value]}</dd>
      </div>
    );
  }

  return (
    <div className="col-span-2">
      <label
        htmlFor="workMode"
        className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-ink-muted"
      >
        <Navigation className="size-3" aria-hidden />
        Work mode
        {mutation.isPending && <Loader2 className="size-3 animate-spin" aria-hidden />}
      </label>
      <select
        id="workMode"
        value={value}
        disabled={mutation.isPending}
        onChange={(event) => mutation.mutate(event.target.value as WorkMode)}
        className="mt-1 h-9 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25 disabled:opacity-60"
      >
        <option value="OFFICE">Office — inside the geofence</option>
        <option value="FIELD">Field — sales, service, collection</option>
        <option value="REMOTE">Remote — works from home</option>
      </select>
      <p className="mt-1 text-[11px] text-ink-muted">{WORK_MODE_HINT[value]}</p>
    </div>
  );
}

export default function EmployeeProfilePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const isAdmin = useAuthStore((state) => state.isAdmin());

  const employeeId = params.id;
  /*
   * The opening tab can be named in the URL, so "Track" in the employee list
   * lands on the map rather than on the overview with one more click to make.
   */
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const [tab, setTab] = React.useState<TabKey>(
    TABS.some((t) => t.key === requestedTab) ? (requestedTab as TabKey) : "overview",
  );

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["employee", employeeId],
    queryFn: () => getEmployee(employeeId),
    enabled: Boolean(employeeId),
  });

  const { data: leaveBalance } = useQuery({
    queryKey: ["employee", employeeId, "leave-balance"],
    queryFn: () => getLeaveBalance(employeeId),
    enabled: Boolean(employeeId) && tab === "leave",
  });

  /** Shown only when the email failed, so the account is never unreachable. */
  const [issuedPassword, setIssuedPassword] = React.useState<string | null>(null);

  const resetPassword = useMutation({
    mutationFn: () => resetEmployeePassword(employeeId),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["employee", employeeId] });
      if (result.temporaryPassword) {
        setIssuedPassword(result.temporaryPassword);
        toast.warning("Password reset, but the email could not be sent", { duration: 8000 });
      } else {
        setIssuedPassword(null);
        toast.success(`A new temporary password was emailed to ${result.email}`);
      }
    },
    onError: (mutationError) => toast.error(getErrorMessage(mutationError)),
  });

  const archive = useMutation({
    mutationFn: () => archiveEmployee(employeeId),
    onSuccess: () => {
      toast.success("Employee archived");
      void queryClient.invalidateQueries({ queryKey: ["employee", employeeId] });
      void queryClient.invalidateQueries({ queryKey: ["employees"] });
    },
    onError: (mutationError) => toast.error(getErrorMessage(mutationError)),
  });

  const restore = useMutation({
    mutationFn: () => restoreEmployee(employeeId),
    onSuccess: () => {
      toast.success("Employee restored");
      void queryClient.invalidateQueries({ queryKey: ["employee", employeeId] });
      void queryClient.invalidateQueries({ queryKey: ["employees"] });
    },
    onError: (mutationError) => toast.error(getErrorMessage(mutationError)),
  });

  if (isLoading) {
    return (
      <div className="flex min-h-full flex-col">
        <Skeleton className="mb-4 h-[168px] rounded-card" />
        <Skeleton className="h-[420px] rounded-card" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="flex min-h-full flex-col">
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-critical-tint text-critical-ink">
              <TriangleAlert className="size-5" />
            </span>
            <p className="text-sm font-semibold text-ink">Could not load this employee</p>
            <p className="max-w-sm text-xs text-ink-muted">{getErrorMessage(error)}</p>
            <div className="mt-1 flex gap-2">
              <Button size="sm" variant="outline" onClick={() => router.back()}>
                Go back
              </Button>
              <Button size="sm" onClick={() => void refetch()}>
                <RefreshCw className="size-3.5" />
                Try again
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const activeSalary = data.salaryStructures?.find((structure) => structure.isActive);
  const primaryBank = data.bankDetails.find((bank) => bank.isPrimary) ?? data.bankDetails[0];

  return (
    <div className="flex min-h-full flex-col">

      <div className="mb-3">
        <Button variant="ghost" size="sm" asChild className="-ml-2">
          <Link href="/employees">
            <ArrowLeft className="size-3.5" />
            All employees
          </Link>
        </Button>
      </div>

      {/* Identity header */}
      <Card className="mb-4">
        <CardContent className="flex flex-wrap items-start gap-5 pt-5">
          <Avatar className="size-16 ring-1 ring-line">
            {data.photoUrl && <AvatarImage src={data.photoUrl} alt="" />}
            <AvatarFallback className="text-lg">{getInitials(data.fullName)}</AvatarFallback>
          </Avatar>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight text-ink">{data.fullName}</h1>
              {data.deletedAt ? (
                <Badge variant="default">
                  <Archive className="size-3" aria-hidden />
                  Archived
                </Badge>
              ) : (
                <EmployeeStatusBadge status={data.status} />
              )}
              {data.login && (
                <Badge variant="brand">
                  <KeyRound className="size-3" aria-hidden />
                  {humanizeEnum(data.login.role)}
                </Badge>
              )}
            </div>

            <p className="mt-1 text-sm text-ink-2">
              {data.designation?.title ?? "No designation"}
              {data.department ? ` · ${data.department.name}` : ""}
            </p>

            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-ink-muted">
              <span className="flex items-center gap-1.5">
                <span className="font-mono tabular">{data.employeeCode}</span>
              </span>
              <a
                href={`mailto:${data.workEmail}`}
                className="flex items-center gap-1.5 hover:text-ink"
              >
                <Mail className="size-3.5" aria-hidden />
                {data.workEmail}
              </a>
              {data.phone && (
                <a href={`tel:${data.phone}`} className="flex items-center gap-1.5 hover:text-ink">
                  <Phone className="size-3.5" aria-hidden />
                  {data.phone}
                </a>
              )}
              <span className="flex items-center gap-1.5">
                <CalendarDays className="size-3.5" aria-hidden />
                Joined {formatDate(data.dateOfJoining)}
                {data.tenureYears > 0 && ` · ${data.tenureYears} yr`}
              </span>
            </div>
          </div>

          {isAdmin && (
            <div className="flex gap-2">
              {/*
                Editing is hidden for an archived employee: their login is
                disabled and their history is being preserved, so a form that
                silently reactivates fields would be the wrong tool. Restore
                first, then edit.
              */}
              {!data.deletedAt && (
                <Button size="sm" variant="outline" asChild>
                  <Link href={`/employees/${data.id}/edit`}>
                    <Pencil className="size-3.5" />
                    Edit details
                  </Link>
                </Button>
              )}

              {data.deletedAt ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => restore.mutate()}
                  disabled={restore.isPending}
                >
                  <ArchiveRestore className="size-3.5" />
                  Restore
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (
                      window.confirm(
                        `Archive ${data.fullName}?

They will be REMOVED FROM THE EMPLOYEE ` +
                          `LIST and can only be found by showing archived records. Their login ` +
                          `is disabled and sessions revoked; attendance and payroll history are ` +
                          `kept.

You can restore them later from Employees, by showing archived ` +
                          `records.`,
                      )
                    ) {
                      archive.mutate();
                    }
                  }}
                  disabled={archive.isPending}
                >
                  <Archive className="size-3.5" />
                  Archive
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/*
        Tabs. "Live location" is hidden for office and remote staff rather than
        shown empty: a tab that exists but never has anything in it reads as a
        broken feature, and offering to track someone the system does not track
        invites the wrong expectation.
      */}
      <div className="mb-4 flex gap-1 overflow-x-auto border-b border-line">
        {TABS.filter(
          (item) =>
            !("fieldOnly" in item) ||
            data.workMode === "FIELD" ||
            data.workMode === "OFFICE",
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            aria-current={tab === item.key ? "page" : undefined}
            className={cn(
              "-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-[13px] font-medium transition-colors",
              tab === item.key
                ? "border-brand-strong text-brand-deep"
                : "border-transparent text-ink-muted hover:text-ink",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "location" && <LiveLocation employeeId={employeeId} />}

      {tab === "overview" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <SectionCard title="Personal information" icon={FileText}>
            <dl className="grid grid-cols-2 gap-4">
              <Field label="Date of birth" value={formatDate(data.dateOfBirth)} />
              <Field label="Gender" value={data.gender ? humanizeEnum(data.gender) : null} />
              <Field
                label="Marital status"
                value={data.maritalStatus ? humanizeEnum(data.maritalStatus) : null}
              />
              <Field
                label="Blood group"
                value={data.bloodGroup ? data.bloodGroup.replace("_", " ").replace("POSITIVE", "+").replace("NEGATIVE", "−") : null}
              />
              <Field label="Nationality" value={data.nationality} />
              <Field label="Personal email" value={data.personalEmail} />
              <Field label="PAN" value={<span className="font-mono">{data.panNumber}</span>} />
              <Field
                label="Aadhaar"
                value={<span className="font-mono">{data.aadhaarNumber}</span>}
              />
            </dl>
          </SectionCard>

          <SectionCard title="Address" icon={MapPin}>
            <dl className="space-y-4">
              <Field
                label="Current address"
                value={
                  [
                    data.currentAddressLine1,
                    data.currentCity,
                    data.currentState,
                    data.currentPostalCode,
                  ]
                    .filter(Boolean)
                    .join(", ") || null
                }
              />
              <Field
                label="Permanent address"
                value={
                  [data.permanentAddressLine1, data.permanentCity, data.permanentState]
                    .filter(Boolean)
                    .join(", ") || null
                }
              />
            </dl>
          </SectionCard>

          <SectionCard
            title="Emergency contacts"
            icon={ShieldAlert}
            empty={data.emergencyContacts.length === 0}
          >
            <ul className="space-y-3">
              {data.emergencyContacts.map((contact) => (
                <li
                  key={contact.id}
                  className="flex items-start justify-between gap-3 rounded-lg border border-line bg-surface-2 p-3"
                >
                  <div>
                    <p className="text-[13px] font-medium text-ink">{contact.name}</p>
                    <p className="text-[11px] text-ink-muted">{contact.relationship}</p>
                    <p className="mt-1 text-xs text-ink-2">{contact.phone}</p>
                  </div>
                  {contact.isPrimary && <Badge variant="brand">Primary</Badge>}
                </li>
              ))}
            </ul>
          </SectionCard>

          <SectionCard title="System access" icon={KeyRound}>
            {data.login ? (
              <dl className="grid grid-cols-2 gap-4">
                <Field label="Login email" value={data.login.email} />
                <Field label="Role" value={humanizeEnum(data.login.role)} />
                <Field
                  label="Account"
                  value={
                    <Badge variant={data.login.isActive ? "good" : "critical"}>
                      {data.login.isActive ? "Active" : "Disabled"}
                    </Badge>
                  }
                />
                <Field
                  label="Last sign-in"
                  value={data.login.lastLoginAt ? formatDate(data.login.lastLoginAt) : "Never"}
                />
                {data.login.mustChangePassword && (
                  <div className="col-span-2">
                    <Badge variant="warning">Temporary password not yet changed</Badge>
                  </div>
                )}

                {/*
                  For an employee who is locked out and cannot use the emailed
                  reset link — a wrong address, an inbox they no longer have.
                  Without this the only remedy was deleting them and starting
                  again, which throws away their attendance and leave too.
                */}
                {isAdmin && (
                  <div className="col-span-2 flex flex-wrap items-center gap-3 border-t border-line pt-4">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={resetPassword.isPending}
                      onClick={() => {
                        if (
                          window.confirm(
                            `Reset the password for ${data.fullName}? They will be signed out ` +
                              `everywhere and emailed a new temporary password to change at ` +
                              `next sign-in.`,
                          )
                        ) {
                          resetPassword.mutate();
                        }
                      }}
                    >
                      {resetPassword.isPending ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <KeyRound className="size-3.5" />
                      )}
                      Reset password
                    </Button>
                    <p className="text-[11px] text-ink-muted">
                      Use this when they cannot receive the reset email themselves.
                    </p>
                  </div>
                )}

                {issuedPassword && (
                  <div className="col-span-2 rounded-lg border border-line bg-surface-2 p-4">
                    <p className="text-[11px] uppercase tracking-wider text-ink-muted">
                      Temporary password
                    </p>
                    <div className="mt-1 flex items-center gap-2">
                      <code className="flex-1 select-all font-mono text-sm text-ink">
                        {issuedPassword}
                      </code>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void navigator.clipboard.writeText(issuedPassword)}
                      >
                        Copy
                      </Button>
                    </div>
                    <p className="mt-2 text-[11px] text-ink-muted">
                      The email could not be delivered, so pass this on directly. It will not be
                      shown again.
                    </p>
                  </div>
                )}
              </dl>
            ) : (
              <p className="py-2 text-xs text-ink-muted">
                This employee has no login. They cannot sign in until one is created.
              </p>
            )}
          </SectionCard>
        </div>
      )}

      {tab === "employment" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <SectionCard title="Employment details" icon={Building2}>
            <dl className="grid grid-cols-2 gap-4">
              <Field label="Employee code" value={<span className="font-mono">{data.employeeCode}</span>} />
              <Field label="Status" value={humanizeEnum(data.status)} />
              <Field label="Department" value={data.department?.name} />
              <Field label="Designation" value={data.designation?.title} />
              <Field label="Employment type" value={humanizeEnum(data.employmentType)} />
              <Field label="Office" value={data.officeLocation?.name} />
              <WorkModeControl
                employeeId={data.id}
                value={data.workMode ?? "OFFICE"}
                canEdit={isAdmin}
              />
              <Field label="Date of joining" value={formatDate(data.dateOfJoining)} />
              <Field label="Confirmation date" value={formatDate(data.confirmationDate)} />
              <Field label="Probation" value={`${data.probationMonths} months`} />
              <Field
                label="Shift"
                value={
                  data.officeLocation
                    ? `${data.officeLocation.shiftStart} – ${data.officeLocation.shiftEnd}`
                    : null
                }
              />
            </dl>
          </SectionCard>

          {(data.resignationDate || data.lastWorkingDay || data.exitReason) && (
            <SectionCard title="Exit details" icon={Archive}>
              <dl className="grid grid-cols-2 gap-4">
                <Field label="Resignation date" value={formatDate(data.resignationDate)} />
                <Field label="Last working day" value={formatDate(data.lastWorkingDay)} />
                <div className="col-span-2">
                  <Field label="Reason" value={data.exitReason} />
                </div>
              </dl>
            </SectionCard>
          )}

          <SectionCard title="Statutory identifiers" icon={FileText}>
            <dl className="grid grid-cols-2 gap-4">
              <Field label="UAN" value={<span className="font-mono">{data.uanNumber}</span>} />
              <Field label="PF number" value={<span className="font-mono">{data.pfNumber}</span>} />
              <Field label="ESI number" value={<span className="font-mono">{data.esiNumber}</span>} />
            </dl>
          </SectionCard>
        </div>
      )}

      {tab === "salary" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <SectionCard title="Current salary structure" icon={Wallet} empty={!activeSalary}>
            {activeSalary && (
              <>
                <div className="mb-4 flex flex-wrap items-baseline gap-x-6 gap-y-2">
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-ink-muted">
                      Annual CTC
                    </p>
                    <p className="text-xl font-semibold text-ink">
                      {formatCurrency(activeSalary.annualCtc)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-ink-muted">
                      Monthly gross
                    </p>
                    <p className="text-xl font-semibold text-ink">
                      {formatCurrency(activeSalary.monthlyGross)}
                    </p>
                  </div>
                </div>

                <Separator className="mb-3" />

                <ul className="space-y-2">
                  {[...activeSalary.items]
                    .sort((a, b) => a.component.displayOrder - b.component.displayOrder)
                    .map((item) => (
                      <li key={item.id} className="flex items-center justify-between text-[13px]">
                        <span className="text-ink-2">{item.component.name}</span>
                        <span className="font-medium text-ink tabular">
                          {formatCurrency(item.monthlyAmount)}
                        </span>
                      </li>
                    ))}
                </ul>

                <Separator className="my-3" />

                <div className="flex flex-wrap gap-1.5">
                  {activeSalary.pfApplicable && <Badge variant="outline">PF</Badge>}
                  {activeSalary.esiApplicable && <Badge variant="outline">ESI</Badge>}
                  {activeSalary.ptApplicable && <Badge variant="outline">Professional tax</Badge>}
                  {activeSalary.tdsApplicable && <Badge variant="outline">TDS</Badge>}
                </div>

                <p className="mt-3 text-[11px] text-ink-muted">
                  Effective from {formatDate(activeSalary.effectiveFrom)}
                  {activeSalary.revisionReason ? ` · ${activeSalary.revisionReason}` : ""}
                </p>
              </>
            )}
          </SectionCard>

          <div className="space-y-4">
            <SectionCard
              title="Bank details"
              icon={Landmark}
              empty={data.bankDetails.length === 0}
            >
              {primaryBank && (
                <dl className="grid grid-cols-2 gap-4">
                  <Field label="Account holder" value={primaryBank.accountHolderName} />
                  <Field label="Bank" value={primaryBank.bankName} />
                  <Field
                    label="Account number"
                    value={<span className="font-mono">{primaryBank.accountNumber}</span>}
                  />
                  <Field
                    label="IFSC"
                    value={<span className="font-mono">{primaryBank.ifscCode}</span>}
                  />
                  <Field label="Branch" value={primaryBank.branchName} />
                  <Field
                    label="Verified"
                    value={
                      <Badge variant={primaryBank.isVerified ? "good" : "warning"}>
                        {primaryBank.isVerified ? "Verified" : "Unverified"}
                      </Badge>
                    }
                  />
                </dl>
              )}
              {data.bankDetails.length > 1 && (
                <p className="mt-3 text-[11px] text-ink-muted">
                  {data.bankDetails.length - 1} other account
                  {data.bankDetails.length - 1 === 1 ? "" : "s"} on file.
                </p>
              )}
            </SectionCard>

            {(data.salaryStructures?.length ?? 0) > 1 && (
              <SectionCard title="Revision history" icon={CalendarDays}>
                <ul className="space-y-2">
                  {data.salaryStructures
                    ?.filter((structure) => !structure.isActive)
                    .map((structure) => (
                      <li
                        key={structure.id}
                        className="flex items-center justify-between text-xs"
                      >
                        <span className="text-ink-muted tabular">
                          {formatDate(structure.effectiveFrom)} –{" "}
                          {structure.effectiveTo ? formatDate(structure.effectiveTo) : "—"}
                        </span>
                        <span className="font-medium text-ink tabular">
                          {formatCurrency(structure.annualCtc)}
                        </span>
                      </li>
                    ))}
                </ul>
              </SectionCard>
            )}
          </div>
        </div>
      )}

      {tab === "background" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <SectionCard
            title="Education"
            icon={GraduationCap}
            empty={data.educations.length === 0}
          >
            <ul className="space-y-3">
              {data.educations.map((education) => (
                <li
                  key={education.id}
                  className="rounded-lg border border-line bg-surface-2 p-3"
                >
                  <p className="text-[13px] font-medium text-ink">
                    {education.degree}
                    {education.specialization ? ` · ${education.specialization}` : ""}
                  </p>
                  <p className="text-xs text-ink-2">{education.institution}</p>
                  <p className="mt-1 text-[11px] text-ink-muted tabular">
                    {[education.startYear, education.endYear].filter(Boolean).join(" – ")}
                    {education.gradeOrCgpa ? ` · ${education.gradeOrCgpa}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          </SectionCard>

          <SectionCard
            title="Work experience"
            icon={Briefcase}
            empty={data.experiences.length === 0}
          >
            <ul className="space-y-3">
              {data.experiences.map((experience) => (
                <li
                  key={experience.id}
                  className="rounded-lg border border-line bg-surface-2 p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[13px] font-medium text-ink">{experience.jobTitle}</p>
                      <p className="text-xs text-ink-2">{experience.companyName}</p>
                    </div>
                    {experience.isCurrent && <Badge variant="brand">Current</Badge>}
                  </div>
                  <p className="mt-1 text-[11px] text-ink-muted tabular">
                    {formatDate(experience.startDate)} –{" "}
                    {experience.endDate ? formatDate(experience.endDate) : "Present"}
                  </p>
                </li>
              ))}
            </ul>
          </SectionCard>
        </div>
      )}

      {tab === "leave" && (
        <SectionCard
          title="Leave balance"
          icon={CalendarDays}
          empty={leaveBalance?.length === 0}
        >
          {leaveBalance && leaveBalance.length > 0 && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {leaveBalance.map((balance) => (
                <div
                  key={balance.id}
                  className="rounded-lg border border-line bg-surface-2 p-4"
                >
                  <div className="mb-2 flex items-center gap-2">
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 rounded-[3px]"
                      style={{ background: balance.leaveType.colorHex ?? "var(--ink-muted)" }}
                    />
                    <p className="text-[13px] font-medium text-ink">{balance.leaveType.name}</p>
                  </div>

                  <p className="text-2xl font-semibold leading-none text-ink tabular">
                    {balance.available}
                  </p>
                  <p className="mt-1 text-[11px] text-ink-muted">days available</p>

                  <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-line pt-2 text-[11px]">
                    <div>
                      <dt className="text-ink-muted">Allotted</dt>
                      <dd className="font-medium text-ink tabular">
                        {balance.allocated + balance.carriedForward}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-ink-muted">Used</dt>
                      <dd className="font-medium text-ink tabular">{balance.used}</dd>
                    </div>
                    <div>
                      <dt className="text-ink-muted">Pending</dt>
                      <dd className="font-medium text-ink tabular">{balance.pending}</dd>
                    </div>
                  </dl>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      )}

      {tab === "documents" && (
        <SectionCard title="Documents" icon={FileText} empty={data.documents.length === 0}>
          <ul className="space-y-2">
            {data.documents.map((document) => (
              <li
                key={document.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface-2 p-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium text-ink">{document.title}</p>
                  <p className="text-[11px] text-ink-muted">
                    {humanizeEnum(document.type)}
                    {document.expiryDate ? ` · expires ${formatDate(document.expiryDate)}` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Badge variant={document.isVerified ? "good" : "warning"}>
                    {document.isVerified ? "Verified" : "Pending"}
                  </Badge>
                  <Button asChild size="sm" variant="outline">
                    <a href={document.fileUrl} target="_blank" rel="noreferrer">
                      View
                    </a>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}
    </div>
  );
}
