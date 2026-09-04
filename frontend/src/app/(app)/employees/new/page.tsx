"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowLeft,
  Loader2,
  UserPlus,
  User,
  Building2,
  Wallet,
  Landmark,
  KeyRound,
  Copy,
  CheckCircle2,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  createEmployee,
  listDepartments,
  listDesignations,
} from "@/services/employee.service";
import { WORK_MODE_HINT } from "@/types";
import { getErrorMessage } from "@/lib/api";
import { formatCurrency } from "@/lib/format";
import { cn } from "@/lib/utils";

/* --- Form schema ---------------------------------------------------------- */

// Mirrors the backend's rules so the user gets feedback before the round trip.
const schema = z
  .object({
    // Personal
    firstName: z.string().trim().min(1, "First name is required").max(80),
    middleName: z.string().trim().max(80).optional().or(z.literal("")),
    lastName: z.string().trim().min(1, "Last name is required").max(80),
    workEmail: z.string().trim().min(1, "Work email is required").email("Enter a valid email"),
    personalEmail: z.string().trim().email("Enter a valid email").optional().or(z.literal("")),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[\d\s-]{7,20}$/, "Enter a valid phone number")
      .optional()
      .or(z.literal("")),
    dateOfBirth: z.string().optional().or(z.literal("")),
    gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional().or(z.literal("")),
    maritalStatus: z
      .enum(["SINGLE", "MARRIED", "DIVORCED", "WIDOWED"])
      .optional()
      .or(z.literal("")),
    panNumber: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{5}\d{4}[A-Z]$/, "PAN must look like ABCDE1234F")
      .optional()
      .or(z.literal("")),
    aadhaarNumber: z
      .string()
      .trim()
      .regex(/^\d{12}$/, "Aadhaar must be 12 digits")
      .optional()
      .or(z.literal("")),
    currentAddressLine1: z.string().trim().max(255).optional().or(z.literal("")),
    currentCity: z.string().trim().max(120).optional().or(z.literal("")),
    currentState: z.string().trim().max(120).optional().or(z.literal("")),
    currentPostalCode: z.string().trim().max(20).optional().or(z.literal("")),

    // Official
    dateOfJoining: z.string().min(1, "Joining date is required"),
    employmentType: z.enum(["FULL_TIME", "PART_TIME", "CONTRACT", "INTERN", "CONSULTANT"]),
    workMode: z.enum(["OFFICE", "FIELD", "REMOTE"]),
    status: z.enum(["ACTIVE", "PROBATION"]),
    departmentId: z.string().optional().or(z.literal("")),
    designationId: z.string().optional().or(z.literal("")),
    probationMonths: z.coerce.number().int().min(0).max(24),

    // Salary
    annualCtc: z.coerce.number().nonnegative("Cannot be negative").optional(),

    // Bank
    accountHolderName: z.string().trim().max(160).optional().or(z.literal("")),
    bankName: z.string().trim().max(160).optional().or(z.literal("")),
    accountNumber: z
      .string()
      .trim()
      .regex(/^\d{6,20}$/, "Account number must be 6-20 digits")
      .optional()
      .or(z.literal("")),
    ifscCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "IFSC must look like HDFC0000123")
      .optional()
      .or(z.literal("")),

    // Access
    createLogin: z.boolean(),
    role: z.enum(["EMPLOYEE", "HR_ADMIN"]),
    sendWelcomeEmail: z.boolean(),
  })
  .refine(
    (data) => !data.dateOfBirth || !data.dateOfJoining || data.dateOfBirth < data.dateOfJoining,
    { message: "Date of birth must be before the joining date", path: ["dateOfBirth"] },
  )
  .refine(
    // Bank details are all-or-nothing — a partial account can't be paid into.
    (data) => {
      const provided = [data.bankName, data.accountNumber, data.ifscCode].filter(Boolean).length;
      return provided === 0 || provided === 3;
    },
    {
      message: "Provide bank name, account number and IFSC together, or leave all blank",
      path: ["accountNumber"],
    },
  );

type FormValues = z.infer<typeof schema>;

/* --- Field helpers -------------------------------------------------------- */

function Labelled({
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

const selectClass =
  "h-9 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/25";

function Section({
  title,
  icon: Icon,
  description,
  children,
}: {
  title: string;
  icon: React.ElementType;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle className="flex items-center gap-2">
            <Icon className="size-4 text-ink-muted" aria-hidden />
            {title}
          </CardTitle>
          {description && <p className="mt-0.5 text-xs text-ink-muted">{description}</p>}
        </div>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

/* --- Page ----------------------------------------------------------------- */

export default function NewEmployeePage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [createdPassword, setCreatedPassword] = React.useState<string | null>(null);
  const [createdName, setCreatedName] = React.useState<string>("");
  const [emailReason, setEmailReason] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      employmentType: "FULL_TIME",
      workMode: "OFFICE",
      status: "ACTIVE",
      probationMonths: 6,
      createLogin: true,
      role: "EMPLOYEE",
      sendWelcomeEmail: true,
      dateOfJoining: new Date().toISOString().slice(0, 10),
    },
  });

  const departmentId = watch("departmentId");
  const annualCtc = watch("annualCtc");
  const createLogin = watch("createLogin");
  const workMode = watch("workMode");

  // The CTC field is optional and arrives as a string mid-typing.
  const monthlyGross = Number(annualCtc || 0) / 12;

  const { data: departments } = useQuery({
    queryKey: ["departments"],
    queryFn: () => listDepartments(),
    staleTime: 5 * 60_000,
  });

  const { data: designations } = useQuery({
    queryKey: ["designations", departmentId],
    queryFn: () => listDesignations(departmentId ? { departmentId } : {}),
    staleTime: 5 * 60_000,
  });

  const mutation = useMutation({
    mutationFn: createEmployee,
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["employees"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success(`${result.employee.fullName} added as ${result.employee.employeeCode}`);

      // The API returns the password only when the welcome email did NOT go
      // out. If we skipped this, the account would exist with a password nobody
      // knows.
      if (result.temporaryPassword) {
        setCreatedName(result.employee.fullName);
        setCreatedPassword(result.temporaryPassword);
        setEmailReason(result.welcomeEmailReason ?? null);
      } else {
        router.push(`/employees/${result.employee.id}`);
      }
    },
    onError: (error) => toast.error(getErrorMessage(error, "Could not create the employee")),
  });

  const onSubmit = (values: FormValues) => {
    // Strip empty strings — the API treats "" as "not provided".
    const clean = <T,>(value: T) => (value === "" ? undefined : value);

    mutation.mutate({
      firstName: values.firstName,
      middleName: clean(values.middleName),
      lastName: values.lastName,
      workEmail: values.workEmail,
      personalEmail: clean(values.personalEmail),
      phone: clean(values.phone),
      dateOfBirth: clean(values.dateOfBirth),
      gender: clean(values.gender),
      maritalStatus: clean(values.maritalStatus),
      panNumber: clean(values.panNumber),
      aadhaarNumber: clean(values.aadhaarNumber),
      currentAddressLine1: clean(values.currentAddressLine1),
      currentCity: clean(values.currentCity),
      currentState: clean(values.currentState),
      currentPostalCode: clean(values.currentPostalCode),
      dateOfJoining: values.dateOfJoining,
      employmentType: values.employmentType,
      workMode: values.workMode,
      status: values.status,
      departmentId: clean(values.departmentId),
      designationId: clean(values.designationId),
      probationMonths: values.probationMonths,
      salary: values.annualCtc ? { annualCtc: values.annualCtc } : undefined,
      bankDetails:
        values.bankName && values.accountNumber && values.ifscCode
          ? {
              accountHolderName:
                values.accountHolderName || `${values.firstName} ${values.lastName}`,
              bankName: values.bankName,
              accountNumber: values.accountNumber,
              ifscCode: values.ifscCode,
            }
          : undefined,
      createLogin: values.createLogin,
      role: values.role,
      sendWelcomeEmail: values.createLogin ? values.sendWelcomeEmail : false,
    });
  };

  // Success screen: the temporary password is shown exactly once.
  if (createdPassword) {
    return (
      <div className="flex min-h-full flex-col">
        <Card className="mx-auto w-full max-w-lg">
          <CardContent className="py-10 text-center">
            <span className="mx-auto mb-4 grid size-12 place-items-center rounded-full bg-good-tint text-good-ink">
              <CheckCircle2 className="size-6" />
            </span>
            <h2 className="text-lg font-semibold text-ink">{createdName} has been added</h2>
            <p className="mt-1 text-sm text-ink-muted">
              {emailReason === "MAIL_DISABLED"
                ? "Email delivery is switched off on this server, so the welcome email was not sent."
                : emailReason
                  ? "The welcome email could not be delivered."
                  : "No welcome email was requested."}{" "}
              Share these credentials directly — this password will not be shown again.
            </p>
            {emailReason && emailReason !== "MAIL_DISABLED" && (
              <p className="mt-2 text-xs text-critical-ink">Mail error: {emailReason}</p>
            )}

            <div className="mt-5 rounded-lg border border-line bg-surface-2 p-4 text-left">
              <p className="text-[11px] uppercase tracking-wider text-ink-muted">
                Temporary password
              </p>
              <div className="mt-1 flex items-center gap-2">
                <code className="flex-1 select-all font-mono text-sm text-ink">
                  {createdPassword}
                </code>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    void navigator.clipboard.writeText(createdPassword);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2000);
                  }}
                >
                  <Copy className="size-3.5" />
                  {copied ? "Copied" : "Copy"}
                </Button>
              </div>
              <p className="mt-2 text-[11px] text-ink-muted">
                They will be required to set their own password at first sign-in.
              </p>
            </div>

            <div className="mt-6 flex justify-center gap-2">
              <Button variant="outline" asChild>
                <Link href="/employees">Back to list</Link>
              </Button>
              <Button onClick={() => window.location.reload()}>Add another</Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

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

      <div className="mb-4">
        <h1 className="text-xl font-semibold tracking-tight text-ink">Add employee</h1>
        <p className="mt-0.5 text-sm text-ink-muted">
          The employee ID is generated automatically. A login and leave balances are created
          as part of this step.
        </p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 pb-8" noValidate>
        <Section title="Personal details" icon={User}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Labelled label="First name" htmlFor="firstName" required error={errors.firstName?.message}>
              <Input id="firstName" {...register("firstName")} />
            </Labelled>
            <Labelled label="Middle name" htmlFor="middleName" error={errors.middleName?.message}>
              <Input id="middleName" {...register("middleName")} />
            </Labelled>
            <Labelled label="Last name" htmlFor="lastName" required error={errors.lastName?.message}>
              <Input id="lastName" {...register("lastName")} />
            </Labelled>

            <Labelled
              label="Work email"
              htmlFor="workEmail"
              required
              error={errors.workEmail?.message}
              hint="Becomes their sign-in address"
            >
              <Input id="workEmail" type="email" {...register("workEmail")} />
            </Labelled>
            <Labelled label="Personal email" htmlFor="personalEmail" error={errors.personalEmail?.message}>
              <Input id="personalEmail" type="email" {...register("personalEmail")} />
            </Labelled>
            <Labelled label="Phone" htmlFor="phone" error={errors.phone?.message}>
              <Input id="phone" placeholder="+91 98200 00000" {...register("phone")} />
            </Labelled>

            <Labelled label="Date of birth" htmlFor="dateOfBirth" error={errors.dateOfBirth?.message}>
              <Input id="dateOfBirth" type="date" {...register("dateOfBirth")} />
            </Labelled>
            <Labelled label="Gender" htmlFor="gender" error={errors.gender?.message}>
              <select id="gender" className={selectClass} {...register("gender")}>
                <option value="">Not specified</option>
                <option value="MALE">Male</option>
                <option value="FEMALE">Female</option>
                <option value="OTHER">Other</option>
              </select>
            </Labelled>
            <Labelled label="Marital status" htmlFor="maritalStatus" error={errors.maritalStatus?.message}>
              <select id="maritalStatus" className={selectClass} {...register("maritalStatus")}>
                <option value="">Not specified</option>
                <option value="SINGLE">Single</option>
                <option value="MARRIED">Married</option>
                <option value="DIVORCED">Divorced</option>
                <option value="WIDOWED">Widowed</option>
              </select>
            </Labelled>

            <Labelled label="PAN" htmlFor="panNumber" error={errors.panNumber?.message}>
              <Input id="panNumber" placeholder="ABCDE1234F" className="font-mono uppercase" {...register("panNumber")} />
            </Labelled>
            <Labelled label="Aadhaar" htmlFor="aadhaarNumber" error={errors.aadhaarNumber?.message}>
              <Input id="aadhaarNumber" placeholder="123456789012" className="font-mono" {...register("aadhaarNumber")} />
            </Labelled>
          </div>

          <Separator className="my-5" />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Labelled label="Address" htmlFor="currentAddressLine1" className="lg:col-span-2">
              <Input id="currentAddressLine1" {...register("currentAddressLine1")} />
            </Labelled>
            <Labelled label="City" htmlFor="currentCity">
              <Input id="currentCity" {...register("currentCity")} />
            </Labelled>
            <Labelled label="State" htmlFor="currentState">
              <Input id="currentState" {...register("currentState")} />
            </Labelled>
          </div>
        </Section>

        <Section title="Official details" icon={Building2}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Labelled label="Date of joining" htmlFor="dateOfJoining" required error={errors.dateOfJoining?.message}>
              <Input id="dateOfJoining" type="date" {...register("dateOfJoining")} />
            </Labelled>

            <Labelled label="Department" htmlFor="departmentId">
              <select id="departmentId" className={selectClass} {...register("departmentId")}>
                <option value="">Unassigned</option>
                {departments?.map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.name}
                  </option>
                ))}
              </select>
            </Labelled>

            <Labelled
              label="Designation"
              htmlFor="designationId"
              hint={departmentId ? "Filtered to the chosen department" : undefined}
            >
              <select id="designationId" className={selectClass} {...register("designationId")}>
                <option value="">Unassigned</option>
                {designations?.map((designation) => (
                  <option key={designation.id} value={designation.id}>
                    {designation.title}
                  </option>
                ))}
              </select>
            </Labelled>

            <Labelled label="Employment type" htmlFor="employmentType">
              <select id="employmentType" className={selectClass} {...register("employmentType")}>
                <option value="FULL_TIME">Full time</option>
                <option value="PART_TIME">Part time</option>
                <option value="CONTRACT">Contract</option>
                <option value="INTERN">Intern</option>
                <option value="CONSULTANT">Consultant</option>
              </select>
            </Labelled>

            <Labelled
              label="Work mode"
              htmlFor="workMode"
              hint={WORK_MODE_HINT[workMode ?? "OFFICE"]}
            >
              <select id="workMode" className={selectClass} {...register("workMode")}>
                <option value="OFFICE">Office — inside the geofence</option>
                <option value="FIELD">Field — sales, service, collection</option>
                <option value="REMOTE">Remote — works from home</option>
              </select>
            </Labelled>

            <Labelled label="Status" htmlFor="status">
              <select id="status" className={selectClass} {...register("status")}>
                <option value="ACTIVE">Active</option>
                <option value="PROBATION">Probation</option>
              </select>
            </Labelled>

            <Labelled label="Probation (months)" htmlFor="probationMonths" error={errors.probationMonths?.message}>
              <Input id="probationMonths" type="number" min={0} max={24} {...register("probationMonths")} />
            </Labelled>
          </div>
        </Section>

        <Section
          title="Salary structure"
          icon={Wallet}
          description="Enter the annual CTC — the component split is derived automatically and can be revised later."
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Labelled label="Annual CTC (₹)" htmlFor="annualCtc" error={errors.annualCtc?.message}>
              <Input id="annualCtc" type="number" min={0} step={1000} placeholder="1800000" {...register("annualCtc")} />
            </Labelled>

            {Number(annualCtc) > 0 && (
              <div className="sm:col-span-2">
                <p className="mb-1.5 text-[13px] font-medium text-ink-2">Derived breakdown</p>
                <div className="rounded-lg border border-line bg-surface-2 p-3">
                  <div className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs">
                    <span className="text-ink-muted">
                      Monthly gross{" "}
                      <span className="font-medium text-ink tabular">
                        {formatCurrency(monthlyGross)}
                      </span>
                    </span>
                    <span className="text-ink-muted">
                      Basic (40%){" "}
                      <span className="font-medium text-ink tabular">
                        {formatCurrency(monthlyGross * 0.4)}
                      </span>
                    </span>
                    <span className="text-ink-muted">
                      HRA (50% of basic){" "}
                      <span className="font-medium text-ink tabular">
                        {formatCurrency(monthlyGross * 0.2)}
                      </span>
                    </span>
                  </div>
                  {monthlyGross <= 21000 && (
                    <p className="mt-2 text-[11px] text-ink-muted">
                      Monthly gross is under ₹21,000 — ESI will apply.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        </Section>

        <Section
          title="Bank details"
          icon={Landmark}
          description="Optional now, but required before this employee can be included in a payroll run."
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Labelled label="Account holder" htmlFor="accountHolderName" hint="Defaults to their full name">
              <Input id="accountHolderName" {...register("accountHolderName")} />
            </Labelled>
            <Labelled label="Bank name" htmlFor="bankName" error={errors.bankName?.message}>
              <Input id="bankName" placeholder="HDFC Bank" {...register("bankName")} />
            </Labelled>
            <Labelled label="Account number" htmlFor="accountNumber" error={errors.accountNumber?.message}>
              <Input id="accountNumber" className="font-mono" {...register("accountNumber")} />
            </Labelled>
            <Labelled label="IFSC" htmlFor="ifscCode" error={errors.ifscCode?.message}>
              <Input id="ifscCode" placeholder="HDFC0000123" className="font-mono uppercase" {...register("ifscCode")} />
            </Labelled>
          </div>
        </Section>

        <Section title="System access" icon={KeyRound}>
          <div className="space-y-4">
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                className="mt-0.5 size-4 accent-[var(--brand-strong)]"
                {...register("createLogin")}
              />
              <span>
                <span className="block text-[13px] font-medium text-ink">Create a login</span>
                <span className="block text-xs text-ink-muted">
                  Generates a temporary password. They must change it at first sign-in.
                </span>
              </span>
            </label>

            <div
              className={cn(
                "grid grid-cols-1 gap-4 sm:grid-cols-2",
                !createLogin && "pointer-events-none opacity-50",
              )}
            >
              <Labelled label="Role" htmlFor="role">
                <select id="role" className={selectClass} disabled={!createLogin} {...register("role")}>
                  <option value="EMPLOYEE">Employee</option>
                  <option value="HR_ADMIN">HR Admin</option>
                </select>
              </Labelled>

              <label className="flex cursor-pointer items-start gap-3 pt-6">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-[var(--brand-strong)]"
                  disabled={!createLogin}
                  {...register("sendWelcomeEmail")}
                />
                <span>
                  <span className="block text-[13px] font-medium text-ink">
                    Send welcome email
                  </span>
                  <span className="block text-xs text-ink-muted">
                    If off, the password is shown to you once instead.
                  </span>
                </span>
              </label>
            </div>

            <div className="rounded-lg border border-line bg-surface-2 p-3">
              <p className="text-[11px] text-ink-muted">
                <Badge variant="outline" className="mr-1.5">
                  Note
                </Badge>
                If the welcome email cannot be delivered — for example when{" "}
                <code className="font-mono">MAIL_ENABLED=false</code> on the server — the
                temporary password is shown to you here instead, so the account is never
                left unreachable.
              </p>
            </div>
          </div>
        </Section>

        <div className="flex items-center justify-end gap-2">
          <Button type="button" variant="outline" asChild>
            <Link href="/employees">Cancel</Link>
          </Button>
          <Button type="submit" disabled={isSubmitting || mutation.isPending}>
            {mutation.isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Creating…
              </>
            ) : (
              <>
                <UserPlus className="size-4" />
                Create employee
              </>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}
