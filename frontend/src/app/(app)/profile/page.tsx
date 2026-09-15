"use client";

import * as React from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Building2,
  CalendarDays,
  CheckCircle2,
  Eye,
  EyeOff,
  IdCard,
  KeyRound,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Shield,
  User,
} from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { getEmployee } from "@/services/employee.service";
import { apiPost, getErrorMessage, resolveMediaUrl } from "@/lib/api";
import { formatDate, getInitials, humanizeEnum } from "@/lib/format";
import { useAuthStore } from "@/store/auth.store";

/**
 * The signed-in person's own page.
 *
 * Two places already linked here — the avatar menu and the employees list —
 * and the route did not exist, so both led to a 404.
 *
 * It has to work for an account with no employee record as well: the
 * superadmin and the HR login were created without one, and a page that only
 * works for staff would leave exactly the people who administer the system
 * with nowhere to change their own password.
 */

const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password"),
    newPassword: z
      .string()
      .min(8, "Use at least 8 characters")
      .regex(/[a-z]/, "Include a lower-case letter")
      .regex(/[A-Z]/, "Include an upper-case letter")
      .regex(/\d/, "Include a number"),
    confirmPassword: z.string().min(1, "Confirm your new password"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: "The new password must be different from the current one",
    path: ["newPassword"],
  });

type PasswordValues = z.infer<typeof passwordSchema>;

function Field({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ElementType;
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-surface-3 text-ink-muted">
        <Icon className="size-4" aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="text-[11px] uppercase tracking-wider text-ink-muted">{label}</p>
        <p className="mt-0.5 break-words text-[13px] text-ink">{value || "—"}</p>
      </div>
    </div>
  );
}

function ChangePassword() {
  const [show, setShow] = React.useState(false);
  const [done, setDone] = React.useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<PasswordValues>({ resolver: zodResolver(passwordSchema) });

  const change = useMutation({
    mutationFn: (values: PasswordValues) => apiPost("/auth/change-password", values),
    onSuccess: () => {
      reset();
      setDone(true);
      toast.success("Password changed");
    },
    onError: (error) => toast.error(getErrorMessage(error, "Could not change the password")),
  });

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="size-4 text-ink-muted" aria-hidden />
            Password
          </CardTitle>
          <p className="mt-0.5 text-xs text-ink-muted">
            At least 8 characters, with an upper-case letter, a lower-case letter and a number.
          </p>
        </div>
      </CardHeader>

      <CardContent>
        {done ? (
          <div className="flex items-start gap-3 rounded-lg border border-line bg-good-tint px-4 py-3">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-good-ink" aria-hidden />
            <div>
              <p className="text-[13px] font-medium text-good-ink">Password changed</p>
              <p className="mt-0.5 text-xs text-good-ink">
                {/*
                  Said plainly because the app is a separate sign-in: someone
                  who changes it here and then cannot get into the app would
                  reasonably think something broke.
                */}
                Use the new password next time you sign in, here and in the staff app.
              </p>
              <Button
                className="mt-3"
                size="sm"
                variant="outline"
                onClick={() => setDone(false)}
              >
                Change it again
              </Button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit((values) => change.mutate(values))}
            className="max-w-md space-y-4"
          >
            <div>
              <label
                htmlFor="currentPassword"
                className="mb-1.5 block text-[13px] font-medium text-ink-2"
              >
                Current password
              </label>
              <div className="relative">
                <Input
                  id="currentPassword"
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  {...register("currentPassword")}
                />
                <button
                  type="button"
                  onClick={() => setShow((value) => !value)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-muted hover:text-ink"
                  aria-label={show ? "Hide passwords" : "Show passwords"}
                >
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              {errors.currentPassword && (
                <p className="mt-1 text-xs text-critical-ink">{errors.currentPassword.message}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="newPassword"
                className="mb-1.5 block text-[13px] font-medium text-ink-2"
              >
                New password
              </label>
              <Input
                id="newPassword"
                type={show ? "text" : "password"}
                autoComplete="new-password"
                {...register("newPassword")}
              />
              {errors.newPassword && (
                <p className="mt-1 text-xs text-critical-ink">{errors.newPassword.message}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="confirmPassword"
                className="mb-1.5 block text-[13px] font-medium text-ink-2"
              >
                Confirm new password
              </label>
              <Input
                id="confirmPassword"
                type={show ? "text" : "password"}
                autoComplete="new-password"
                {...register("confirmPassword")}
              />
              {errors.confirmPassword && (
                <p className="mt-1 text-xs text-critical-ink">{errors.confirmPassword.message}</p>
              )}
            </div>

            <Button type="submit" disabled={change.isPending}>
              {change.isPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <KeyRound className="size-4" />
              )}
              Change password
            </Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

export default function ProfilePage() {
  const user = useAuthStore((state) => state.user);
  const employeeId = user?.employee?.id;

  const { data, isLoading } = useQuery({
    queryKey: ["employee", employeeId],
    queryFn: () => getEmployee(employeeId as string),
    // An admin login has no employee record; the account card still renders.
    enabled: Boolean(employeeId),
  });

  if (!user) {
    return <Skeleton className="h-[320px] rounded-card" />;
  }

  const displayName = data?.fullName ?? user.employee?.fullName ?? user.email;
  const photo = resolveMediaUrl(data?.photoUrl ?? user.employee?.photoUrl ?? null);

  return (
    <div className="flex min-h-full flex-col">
      <div className="mb-4">
        <h1 className="text-xl font-semibold tracking-tight text-ink">My profile</h1>
        <p className="mt-0.5 text-sm text-ink-muted">
          Your own details and sign-in. HR keeps the rest of your record up to date.
        </p>
      </div>

      <div className="space-y-4">
        <Card>
          <CardContent className="flex flex-wrap items-center gap-4 py-5">
            <Avatar className="size-16">
              {photo && <AvatarImage src={photo} alt={displayName} />}
              <AvatarFallback className="text-lg">{getInitials(displayName)}</AvatarFallback>
            </Avatar>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold text-ink">{displayName}</h2>
                <Badge variant="default">
                  <Shield className="size-3" aria-hidden />
                  {humanizeEnum(user.role)}
                </Badge>
              </div>
              <p className="mt-0.5 text-sm text-ink-muted">
                {data?.designation?.title ?? "—"}
                {data?.department ? ` · ${data.department.name}` : ""}
              </p>
            </div>

            {employeeId && (
              <Button variant="outline" size="sm" asChild>
                <Link href={`/employees/${employeeId}`}>View full record</Link>
              </Button>
            )}
          </CardContent>
        </Card>

        {isLoading && employeeId ? (
          <Skeleton className="h-[220px] rounded-card" />
        ) : data ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <User className="size-4 text-ink-muted" aria-hidden />
                Details
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              <Field icon={IdCard} label="Employee ID" value={data.employeeCode} />
              <Field icon={Mail} label="Work email" value={data.workEmail} />
              <Field icon={Phone} label="Phone" value={data.phone} />
              <Field
                icon={CalendarDays}
                label="Joined"
                value={data.dateOfJoining ? formatDate(data.dateOfJoining) : null}
              />
              <Field
                icon={Building2}
                label="Office"
                value={data.officeLocation ? data.officeLocation.name : null}
              />
              <Field
                icon={MapPin}
                label="Work mode"
                value={data.workMode ? humanizeEnum(data.workMode) : null}
              />
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="py-8 text-center">
              <p className="text-sm font-semibold text-ink">This is an administrator account</p>
              <p className="mx-auto mt-1 max-w-md text-xs text-ink-muted">
                {/*
                  Explains rather than showing an empty record: these logins are
                  deliberately not attached to an employee, so there is nothing
                  missing to go and fix.
                */}
                It is not linked to an employee record, so there is no attendance, leave or
                payslip of its own. You can still change your password below.
              </p>
            </CardContent>
          </Card>
        )}

        <ChangePassword />
      </div>
    </div>
  );
}
