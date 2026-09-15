"use client";

import * as React from "react";
import { useParams, useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Loader2, Save, User, Building2, Wallet, Landmark, IdCard } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Labelled, Section, selectClass } from "@/components/employees/form-fields";
import {
  getEmployee,
  updateEmployee,
  reviseSalary,
  addSubResource,
  updateSubResource,
  listDepartments,
  listDesignations,
} from "@/services/employee.service";
import { WORK_MODE_HINT } from "@/types";
import { getErrorMessage } from "@/lib/api";

/* --- Form schema ---------------------------------------------------------- */

/**
 * Mirrors the backend's rules, and treats "" as "leave it alone".
 *
 * Everything except the name, work email and joining date is optional, because
 * this form exists to fill in what was unknown at hire — PAN, Aadhaar, date of
 * birth, bank account — a field at a time, over weeks. Requiring a complete
 * profile to save one corrected phone number would guarantee it never gets
 * corrected.
 */
const blank = z.literal("");

const schema = z
  .object({
    firstName: z.string().trim().min(1, "First name is required").max(80),
    middleName: z.string().trim().max(80).optional().or(blank),
    lastName: z.string().trim().min(1, "Last name is required").max(80),
    workEmail: z.string().trim().min(1, "Work email is required").email("Enter a valid email"),
    personalEmail: z.string().trim().email("Enter a valid email").optional().or(blank),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[\d\s-]{7,20}$/, "Enter a valid phone number")
      .optional()
      .or(blank),
    alternatePhone: z
      .string()
      .trim()
      .regex(/^\+?[\d\s-]{7,20}$/, "Enter a valid phone number")
      .optional()
      .or(blank),
    dateOfBirth: z.string().optional().or(blank),
    gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional().or(blank),
    maritalStatus: z.enum(["SINGLE", "MARRIED", "DIVORCED", "WIDOWED"]).optional().or(blank),
    bloodGroup: z
      .enum([
        "A_POSITIVE", "A_NEGATIVE", "B_POSITIVE", "B_NEGATIVE",
        "AB_POSITIVE", "AB_NEGATIVE", "O_POSITIVE", "O_NEGATIVE",
      ])
      .optional()
      .or(blank),
    nationality: z.string().trim().max(80).optional().or(blank),

    panNumber: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{5}\d{4}[A-Z]$/, "PAN must look like ABCDE1234F")
      .optional()
      .or(blank),
    aadhaarNumber: z
      .string()
      .trim()
      .regex(/^\d{12}$/, "Aadhaar must be 12 digits")
      .optional()
      .or(blank),
    uanNumber: z.string().trim().max(24).optional().or(blank),
    pfNumber: z.string().trim().max(32).optional().or(blank),
    esiNumber: z.string().trim().max(32).optional().or(blank),

    currentAddressLine1: z.string().trim().max(255).optional().or(blank),
    currentCity: z.string().trim().max(120).optional().or(blank),
    currentState: z.string().trim().max(120).optional().or(blank),
    currentPostalCode: z.string().trim().max(20).optional().or(blank),
    permanentAddressLine1: z.string().trim().max(255).optional().or(blank),
    permanentCity: z.string().trim().max(120).optional().or(blank),
    permanentState: z.string().trim().max(120).optional().or(blank),

    dateOfJoining: z.string().min(1, "Joining date is required"),
    confirmationDate: z.string().optional().or(blank),
    employmentType: z.enum(["FULL_TIME", "PART_TIME", "CONTRACT", "INTERN", "CONSULTANT"]),
    workMode: z.enum(["OFFICE", "FIELD", "REMOTE"]),
    status: z.enum(["ACTIVE", "PROBATION"]),
    departmentId: z.string().optional().or(blank),
    designationId: z.string().optional().or(blank),
    probationMonths: z.coerce.number().int().min(0).max(24),

    annualCtc: z.coerce.number().nonnegative("Cannot be negative").optional(),
    revisionReason: z.string().trim().max(1000).optional().or(blank),

    /*
     * Deductions. The switch decides whether it applies at all; the figure
     * beside it is this employee's own rate. Left blank, the company default
     * is used — which is not the same as 0, where nothing is deducted on
     * purpose.
     */
    pfApplicable: z.boolean(),
    pfPercent: z.coerce.number().min(0, "Cannot be negative").max(100, "Cannot exceed 100%").optional().or(blank),
    ptApplicable: z.boolean(),
    ptAmount: z.coerce.number().min(0, "Cannot be negative").max(100000).optional().or(blank),
    tdsApplicable: z.boolean(),
    tdsPercent: z.coerce.number().min(0, "Cannot be negative").max(100, "Cannot exceed 100%").optional().or(blank),

    accountHolderName: z.string().trim().max(160).optional().or(blank),
    bankName: z.string().trim().max(160).optional().or(blank),
    accountNumber: z
      .string()
      .trim()
      .regex(/^\d{6,20}$/, "Account number must be 6-20 digits")
      .optional()
      .or(blank),
    ifscCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "IFSC must look like HDFC0000123")
      .optional()
      .or(blank),
  })
  .refine(
    (data) => !data.dateOfBirth || !data.dateOfJoining || data.dateOfBirth < data.dateOfJoining,
    { message: "Date of birth must be before the joining date", path: ["dateOfBirth"] },
  )
  .refine(
    // A partial account cannot be paid into, so it is all three or none.
    (data) => {
      const filled = [data.bankName, data.accountNumber, data.ifscCode].filter(Boolean).length;
      return filled === 0 || filled === 3;
    },
    {
      message: "Provide bank name, account number and IFSC together, or leave all blank",
      path: ["accountNumber"],
    },
  );

type FormValues = z.infer<typeof schema>;

/** Stored enum paired with the notation people actually use. */
const BLOOD_GROUPS: [string, string][] = [
  ["A_POSITIVE", "A+"], ["A_NEGATIVE", "A-"],
  ["B_POSITIVE", "B+"], ["B_NEGATIVE", "B-"],
  ["AB_POSITIVE", "AB+"], ["AB_NEGATIVE", "AB-"],
  ["O_POSITIVE", "O+"], ["O_NEGATIVE", "O-"],
];

/** Dates arrive as ISO timestamps; the date input wants only the day. */
const asDateInput = (value: string | null | undefined) => (value ? value.slice(0, 10) : "");

/* --- Page ----------------------------------------------------------------- */

export default function EditEmployeePage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const id = params.id;
  const queryClient = useQueryClient();

  const { data, isLoading, isError } = useQuery({
    queryKey: ["employee", id],
    queryFn: () => getEmployee(id),
    enabled: Boolean(id),
  });

  const { data: departments } = useQuery({
    queryKey: ["departments"],
    queryFn: () => listDepartments(),
    staleTime: 5 * 60_000,
  });

  const { data: designations } = useQuery({
    queryKey: ["designations"],
    queryFn: () => listDesignations(),
    staleTime: 5 * 60_000,
  });

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors, dirtyFields, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  // The hint under the work mode select depends on what is currently chosen.
  const workMode = watch("workMode");

  const bank = data?.bankDetails?.[0];
  const activeSalary = data?.salaryStructures?.find((structure) => structure.isActive);

  // Fill the form once the employee arrives, and again if it is refetched.
  React.useEffect(() => {
    if (!data) return;
    reset({
      firstName: data.firstName ?? "",
      middleName: data.middleName ?? "",
      lastName: data.lastName ?? "",
      workEmail: data.workEmail ?? "",
      personalEmail: data.personalEmail ?? "",
      phone: data.phone ?? "",
      alternatePhone: data.alternatePhone ?? "",
      dateOfBirth: asDateInput(data.dateOfBirth),
      gender: (data.gender ?? "") as FormValues["gender"],
      maritalStatus: (data.maritalStatus ?? "") as FormValues["maritalStatus"],
      bloodGroup: (data.bloodGroup ?? "") as FormValues["bloodGroup"],
      nationality: data.nationality ?? "",
      panNumber: data.panNumber ?? "",
      aadhaarNumber: data.aadhaarNumber ?? "",
      uanNumber: data.uanNumber ?? "",
      pfNumber: data.pfNumber ?? "",
      esiNumber: data.esiNumber ?? "",
      currentAddressLine1: data.currentAddressLine1 ?? "",
      currentCity: data.currentCity ?? "",
      currentState: data.currentState ?? "",
      currentPostalCode: data.currentPostalCode ?? "",
      permanentAddressLine1: data.permanentAddressLine1 ?? "",
      permanentCity: data.permanentCity ?? "",
      permanentState: data.permanentState ?? "",
      dateOfJoining: asDateInput(data.dateOfJoining),
      confirmationDate: asDateInput(data.confirmationDate),
      employmentType: (data.employmentType ?? "FULL_TIME") as FormValues["employmentType"],
      workMode: (data.workMode ?? "OFFICE") as FormValues["workMode"],
      status: (data.status === "PROBATION" ? "PROBATION" : "ACTIVE") as FormValues["status"],
      departmentId: data.department?.id ?? "",
      designationId: data.designation?.id ?? "",
      probationMonths: data.probationMonths ?? 6,
      annualCtc: activeSalary ? Number(activeSalary.annualCtc) : undefined,
      revisionReason: "",
      pfApplicable: activeSalary ? Boolean(activeSalary.pfApplicable) : true,
      pfPercent: activeSalary?.pfPercent != null ? Number(activeSalary.pfPercent) : "",
      ptApplicable: activeSalary ? Boolean(activeSalary.ptApplicable) : true,
      ptAmount: activeSalary?.ptAmount != null ? Number(activeSalary.ptAmount) : "",
      tdsApplicable: activeSalary ? Boolean(activeSalary.tdsApplicable) : true,
      tdsPercent: activeSalary?.tdsPercent != null ? Number(activeSalary.tdsPercent) : "",
      accountHolderName: bank?.accountHolderName ?? "",
      bankName: bank?.bankName ?? "",
      accountNumber: bank?.accountNumber ?? "",
      ifscCode: bank?.ifscCode ?? "",
    });
  }, [data, activeSalary, bank, reset]);

  const save = useMutation({
    mutationFn: async (values: FormValues) => {
      /*
       * Only what changed is sent.
       *
       * A blanket update would write every field back on every save, so one
       * person correcting a phone number would silently overwrite whatever
       * another had just typed into a field this form happens to render.
       */
      const changed = <K extends keyof FormValues>(key: K) => Boolean(dirtyFields[key]);
      const patch: Record<string, unknown> = {};
      const put = (key: keyof FormValues) => {
        if (!changed(key)) return;
        const value = values[key];
        /*
          An emptied box is an instruction to erase, so it is sent as null.
          A field left out of the patch entirely is the other case — leave it
          alone — and the two must not collapse into each other.
        */
        patch[key as string] = value === "" ? null : value;
      };

      (
        [
          "firstName", "middleName", "lastName", "workEmail", "personalEmail", "phone",
          "alternatePhone", "dateOfBirth", "gender", "maritalStatus", "bloodGroup",
          "nationality", "panNumber", "aadhaarNumber", "uanNumber", "pfNumber", "esiNumber",
          "currentAddressLine1", "currentCity", "currentState", "currentPostalCode",
          "permanentAddressLine1", "permanentCity", "permanentState",
          "dateOfJoining", "confirmationDate", "employmentType", "workMode", "status",
          "departmentId", "designationId", "probationMonths",
        ] as (keyof FormValues)[]
      ).forEach(put);

      if (Object.keys(patch).length > 0) {
        await updateEmployee(id, patch);
      }

      // Salary is a revision, not a field: it writes a new structure and keeps
      // the old one, so it is only sent when the figure actually moved.
      const deductionsTouched =
        changed("pfApplicable") || changed("pfPercent") ||
        changed("ptApplicable") || changed("ptAmount") ||
        changed("tdsApplicable") || changed("tdsPercent");

      if ((changed("annualCtc") || deductionsTouched) && values.annualCtc && values.annualCtc > 0) {
        await reviseSalary(id, {
          annualCtc: values.annualCtc,
          revisionReason: values.revisionReason || undefined,
          pfApplicable: values.pfApplicable,
          ptApplicable: values.ptApplicable,
          tdsApplicable: values.tdsApplicable,
          // "" means leave it to the company default, so it is not sent at all.
          pfPercent: values.pfPercent === "" ? undefined : Number(values.pfPercent),
          ptAmount: values.ptAmount === "" ? undefined : Number(values.ptAmount),
          tdsPercent: values.tdsPercent === "" ? undefined : Number(values.tdsPercent),
        });
      }

      const bankTouched =
        changed("accountHolderName") || changed("bankName") ||
        changed("accountNumber") || changed("ifscCode");

      if (bankTouched && values.bankName && values.accountNumber && values.ifscCode) {
        const body = {
          accountHolderName:
            values.accountHolderName ||
              [values.firstName, values.middleName, values.lastName]
                .filter(Boolean)
                .join(' '),
          bankName: values.bankName,
          accountNumber: values.accountNumber,
          ifscCode: values.ifscCode,
          isPrimary: true,
        };
        if (bank?.id) {
          await updateSubResource(id, "bank-details", bank.id, body);
        } else {
          await addSubResource(id, "bank-details", body);
        }
      }

      return Object.keys(patch).length + (bankTouched ? 1 : 0);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["employee", id] });
      void queryClient.invalidateQueries({ queryKey: ["employees"] });
      toast.success("Employee details saved");
      router.push(`/employees/${id}`);
    },
    onError: (error) => toast.error(getErrorMessage(error, "Could not save the changes")),
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16 rounded-card" />
        <Skeleton className="h-[300px] rounded-card" />
        <Skeleton className="h-[240px] rounded-card" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <Card>
        <CardContent className="py-14 text-center">
          <p className="text-sm font-semibold text-ink">Employee not found</p>
          <Button className="mt-4" variant="outline" onClick={() => router.push("/employees")}>
            Back to employees
          </Button>
        </CardContent>
      </Card>
    );
  }

  const dirtyCount = Object.keys(dirtyFields).length;

  return (
    <form onSubmit={handleSubmit((values) => save.mutate(values))} className="flex min-h-full flex-col">
      <Button variant="ghost" size="sm" asChild className="-ml-2 w-fit">
        <a href={`/employees/${id}`}>
          <ArrowLeft className="size-4" />
          Back to profile
        </a>
      </Button>

      <div className="mb-4 mt-2">
        <h1 className="text-xl font-semibold tracking-tight text-ink">
          Edit {data.fullName}
        </h1>
        <p className="mt-0.5 text-sm text-ink-muted">
          {data.employeeCode} · fill in whatever the employee could not provide at joining.
        </p>
      </div>

      <div className="space-y-4">
        <Section title="Personal information" icon={User}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Labelled label="First name" htmlFor="firstName" required error={errors.firstName?.message}>
              <Input id="firstName" {...register("firstName")} />
            </Labelled>
            <Labelled label="Middle name" htmlFor="middleName" error={errors.middleName?.message}>
              <Input id="middleName" {...register("middleName")} />
            </Labelled>
            <Labelled label="Last name" htmlFor="lastName" required error={errors.lastName?.message}>
              <Input id="lastName" {...register("lastName")} />
            </Labelled>

            <Labelled label="Date of birth" htmlFor="dateOfBirth" error={errors.dateOfBirth?.message}>
              <Input id="dateOfBirth" type="date" {...register("dateOfBirth")} />
            </Labelled>
            <Labelled label="Gender" htmlFor="gender" error={errors.gender?.message}>
              <select id="gender" className={selectClass} {...register("gender")}>
                <option value="">Not recorded</option>
                <option value="MALE">Male</option>
                <option value="FEMALE">Female</option>
                <option value="OTHER">Other</option>
              </select>
            </Labelled>
            <Labelled label="Marital status" htmlFor="maritalStatus" error={errors.maritalStatus?.message}>
              <select id="maritalStatus" className={selectClass} {...register("maritalStatus")}>
                <option value="">Not recorded</option>
                <option value="SINGLE">Single</option>
                <option value="MARRIED">Married</option>
                <option value="DIVORCED">Divorced</option>
                <option value="WIDOWED">Widowed</option>
              </select>
            </Labelled>

            <Labelled label="Blood group" htmlFor="bloodGroup" error={errors.bloodGroup?.message}>
              <select id="bloodGroup" className={selectClass} {...register("bloodGroup")}>
                <option value="">Not recorded</option>
                {/*
                  The value is the stored enum, the label is what a human
                  writes on a form. Submitting "B+" is rejected — the column
                  holds B_POSITIVE.
                */}
                {BLOOD_GROUPS.map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </Labelled>
            <Labelled label="Nationality" htmlFor="nationality" error={errors.nationality?.message}>
              <Input id="nationality" placeholder="Indian" {...register("nationality")} />
            </Labelled>
            <Labelled label="Personal email" htmlFor="personalEmail" error={errors.personalEmail?.message}>
              <Input id="personalEmail" type="email" {...register("personalEmail")} />
            </Labelled>

            <Labelled label="Work email" htmlFor="workEmail" required error={errors.workEmail?.message}
              hint="This is also their login.">
              <Input id="workEmail" type="email" {...register("workEmail")} />
            </Labelled>
            <Labelled label="Phone" htmlFor="phone" error={errors.phone?.message}>
              <Input id="phone" {...register("phone")} />
            </Labelled>
            <Labelled label="Alternate phone" htmlFor="alternatePhone" error={errors.alternatePhone?.message}>
              <Input id="alternatePhone" {...register("alternatePhone")} />
            </Labelled>
          </div>
        </Section>

        <Section
          title="Identity and statutory"
          icon={IdCard}
          description="Needed before payroll can file returns for this employee."
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Labelled label="PAN" htmlFor="panNumber" error={errors.panNumber?.message}>
              <Input id="panNumber" placeholder="ABCDE1234F" className="font-mono uppercase" {...register("panNumber")} />
            </Labelled>
            <Labelled label="Aadhaar" htmlFor="aadhaarNumber" error={errors.aadhaarNumber?.message}>
              <Input id="aadhaarNumber" placeholder="123456789012" className="font-mono" {...register("aadhaarNumber")} />
            </Labelled>
            <Labelled label="UAN" htmlFor="uanNumber" error={errors.uanNumber?.message}>
              <Input id="uanNumber" className="font-mono" {...register("uanNumber")} />
            </Labelled>
            <Labelled label="PF number" htmlFor="pfNumber" error={errors.pfNumber?.message}>
              <Input id="pfNumber" className="font-mono" {...register("pfNumber")} />
            </Labelled>
            <Labelled label="ESI number" htmlFor="esiNumber" error={errors.esiNumber?.message}>
              <Input id="esiNumber" className="font-mono" {...register("esiNumber")} />
            </Labelled>
          </div>
        </Section>

        <Section title="Address" icon={Building2}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Labelled label="Current address" htmlFor="currentAddressLine1" className="lg:col-span-2"
              error={errors.currentAddressLine1?.message}>
              <Input id="currentAddressLine1" {...register("currentAddressLine1")} />
            </Labelled>
            <Labelled label="City" htmlFor="currentCity" error={errors.currentCity?.message}>
              <Input id="currentCity" {...register("currentCity")} />
            </Labelled>
            <Labelled label="State" htmlFor="currentState" error={errors.currentState?.message}>
              <Input id="currentState" {...register("currentState")} />
            </Labelled>

            <Labelled label="Permanent address" htmlFor="permanentAddressLine1" className="lg:col-span-2"
              error={errors.permanentAddressLine1?.message}>
              <Input id="permanentAddressLine1" {...register("permanentAddressLine1")} />
            </Labelled>
            <Labelled label="City" htmlFor="permanentCity" error={errors.permanentCity?.message}>
              <Input id="permanentCity" {...register("permanentCity")} />
            </Labelled>
            <Labelled label="State" htmlFor="permanentState" error={errors.permanentState?.message}>
              <Input id="permanentState" {...register("permanentState")} />
            </Labelled>
            <Labelled label="Postal code" htmlFor="currentPostalCode" error={errors.currentPostalCode?.message}>
              <Input id="currentPostalCode" {...register("currentPostalCode")} />
            </Labelled>
          </div>
        </Section>

        <Section title="Employment" icon={Building2}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Labelled label="Joining date" htmlFor="dateOfJoining" required error={errors.dateOfJoining?.message}>
              <Input id="dateOfJoining" type="date" {...register("dateOfJoining")} />
            </Labelled>
            <Labelled label="Confirmation date" htmlFor="confirmationDate" error={errors.confirmationDate?.message}>
              <Input id="confirmationDate" type="date" {...register("confirmationDate")} />
            </Labelled>
            <Labelled label="Probation (months)" htmlFor="probationMonths" error={errors.probationMonths?.message}>
              <Input id="probationMonths" type="number" min={0} max={24} {...register("probationMonths")} />
            </Labelled>

            <Labelled label="Department" htmlFor="departmentId" error={errors.departmentId?.message}>
              <select id="departmentId" className={selectClass} {...register("departmentId")}>
                <option value="">Not assigned</option>
                {(departments ?? []).map((department) => (
                  <option key={department.id} value={department.id}>{department.name}</option>
                ))}
              </select>
            </Labelled>
            <Labelled label="Designation" htmlFor="designationId" error={errors.designationId?.message}>
              <select id="designationId" className={selectClass} {...register("designationId")}>
                <option value="">Not assigned</option>
                {(designations ?? []).map((designation) => (
                  <option key={designation.id} value={designation.id}>{designation.title}</option>
                ))}
              </select>
            </Labelled>
            <Labelled label="Employment type" htmlFor="employmentType" error={errors.employmentType?.message}>
              <select id="employmentType" className={selectClass} {...register("employmentType")}>
                <option value="FULL_TIME">Full time</option>
                <option value="PART_TIME">Part time</option>
                <option value="CONTRACT">Contract</option>
                <option value="INTERN">Intern</option>
                <option value="CONSULTANT">Consultant</option>
              </select>
            </Labelled>

            <Labelled label="Work mode" htmlFor="workMode" error={errors.workMode?.message}
              hint={WORK_MODE_HINT[workMode ?? "OFFICE"]}>
              <select id="workMode" className={selectClass} {...register("workMode")}>
                <option value="OFFICE">Office — punch inside the geofence</option>
                <option value="FIELD">Field — sales, service, collection</option>
                <option value="REMOTE">Remote — no location check</option>
              </select>
            </Labelled>
            <Labelled label="Status" htmlFor="status" error={errors.status?.message}>
              <select id="status" className={selectClass} {...register("status")}>
                <option value="ACTIVE">Active</option>
                <option value="PROBATION">Probation</option>
              </select>
            </Labelled>
          </div>
        </Section>

        <Section
          title="Salary"
          icon={Wallet}
          description={
            activeSalary
              ? "Changing this records a revision; the previous structure is kept."
              : "No salary structure yet — payroll cannot include this employee until there is one."
          }
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Labelled label="Annual CTC (₹)" htmlFor="annualCtc" error={errors.annualCtc?.message}>
              <Input id="annualCtc" type="number" min={0} step={1000} {...register("annualCtc")} />
            </Labelled>
            <Labelled label="Reason for revision" htmlFor="revisionReason" error={errors.revisionReason?.message}
              hint="Recorded against the new structure.">
              <Input id="revisionReason" placeholder="Annual review" {...register("revisionReason")} />
            </Labelled>
          </div>

          {/*
            Deductions, per employee.
            The switch decides whether it applies; the box beside it is this
            person's own rate. Blank means the company default, which is not
            the same as 0 — that would be a decision to deduct nothing.
          */}
          <div className="mt-6 border-t border-line pt-5">
            <p className="text-[13px] font-medium text-ink">Deductions</p>
            <p className="mt-0.5 text-xs text-ink-muted">
              Leave a figure blank to use the company default from Settings. Enter 0 to deduct
              nothing.
            </p>

            <div className="mt-4 space-y-4">
              {[
                {
                  key: "pf" as const,
                  label: "Provident fund",
                  toggle: "pfApplicable" as const,
                  field: "pfPercent" as const,
                  unit: "%",
                  placeholder: "12",
                  hint: "Percentage of basic, capped at the ₹15,000 wage ceiling. The employer match moves with it.",
                },
                {
                  key: "pt" as const,
                  label: "Professional tax",
                  toggle: "ptApplicable" as const,
                  field: "ptAmount" as const,
                  unit: "₹",
                  placeholder: "200",
                  hint: "A flat amount each month, not a percentage.",
                },
                {
                  key: "tds" as const,
                  label: "TDS",
                  toggle: "tdsApplicable" as const,
                  field: "tdsPercent" as const,
                  unit: "%",
                  placeholder: "10",
                  hint: "Percentage of monthly gross. Blank falls back to the income-tax slabs, which assume no investment declarations.",
                },
              ].map((row) => {
                const on = watch(row.toggle);
                return (
                  <div key={row.key} className="grid gap-3 sm:grid-cols-[1fr_10rem] sm:items-start">
                    <label className="flex cursor-pointer items-start gap-2.5">
                      <input
                        type="checkbox"
                        className="mt-0.5 size-4 accent-brand-strong"
                        {...register(row.toggle)}
                      />
                      <span>
                        <span className="block text-[13px] font-medium text-ink">{row.label}</span>
                        <span className="mt-0.5 block text-[11px] text-ink-muted">{row.hint}</span>
                      </span>
                    </label>

                    <div className="flex items-center gap-2">
                      <span className="text-sm text-ink-muted">{row.unit}</span>
                      <Input
                        type="number"
                        min={0}
                        step={row.unit === "%" ? 0.01 : 1}
                        placeholder={row.placeholder}
                        disabled={!on}
                        aria-label={`${row.label} rate`}
                        {...register(row.field)}
                      />
                    </div>
                    {errors[row.field] && (
                      <p className="text-xs text-critical-ink sm:col-span-2">
                        {errors[row.field]?.message as string}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </Section>

        <Section
          title="Bank account"
          icon={Landmark}
          description="Required before this employee can be paid."
        >
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Labelled label="Account holder" htmlFor="accountHolderName" error={errors.accountHolderName?.message}
              hint="Defaults to their full name.">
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
      </div>

      <div className="sticky bottom-0 mt-4 flex items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 py-3 shadow-[var(--shadow-raised)]">
        <p className="text-xs text-ink-muted">
          {dirtyCount > 0
            ? `${dirtyCount} field${dirtyCount === 1 ? "" : "s"} changed.`
            : "No changes yet."}
        </p>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={() => router.push(`/employees/${id}`)}>
            Cancel
          </Button>
          <Button type="submit" disabled={dirtyCount === 0 || isSubmitting || save.isPending}>
            {save.isPending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
            Save changes
          </Button>
        </div>
      </div>
    </form>
  );
}
