"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import Link from "next/link";
import { CheckCircle2, Eye, EyeOff, KeyRound, Loader2, TriangleAlert } from "lucide-react";

import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiPost, getErrorMessage } from "@/lib/api";

/**
 * The page the "Reset password" email links to.
 *
 * The endpoint behind it has existed since the beginning; this page had not, so
 * every reset email led to a 404 and an employee who forgot their password had
 * no way back in at all. Deliberately public and deliberately plain: whoever
 * opens it is, by definition, locked out.
 */
const schema = z
  .object({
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
  });

type Values = z.infer<typeof schema>;

function ResetForm() {
  const router = useRouter();
  const params = useSearchParams();
  const token = params.get("token") ?? "";

  const [show, setShow] = React.useState(false);
  const [done, setDone] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<Values>({ resolver: zodResolver(schema) });

  const onSubmit = async (values: Values) => {
    setSubmitting(true);
    try {
      await apiPost("/auth/reset-password", {
        token,
        newPassword: values.newPassword,
        confirmPassword: values.confirmPassword,
      });
      setDone(true);
    } catch (error) {
      // The usual cause is an expired link, and saying so saves a support call.
      toast.error(getErrorMessage(error, "That reset link is no longer valid"), { duration: 8000 });
    } finally {
      setSubmitting(false);
    }
  };

  if (!token) {
    return (
      <div className="rounded-card border border-line bg-surface p-6 text-center">
        <span className="mx-auto mb-3 grid size-11 place-items-center rounded-full bg-warning-tint text-warning-ink">
          <TriangleAlert className="size-5" />
        </span>
        <h2 className="text-base font-semibold text-ink">This link is incomplete</h2>
        <p className="mx-auto mt-1 max-w-sm text-sm text-ink-muted">
          Open the <strong>Reset password</strong> link from your email directly, rather than
          copying part of it. If the link has expired, ask for a new one from the app.
        </p>
        <Button className="mt-5" variant="outline" onClick={() => router.push("/login")}>
          Back to sign in
        </Button>
      </div>
    );
  }

  if (done) {
    return (
      <div className="rounded-card border border-line bg-surface p-6 text-center">
        <span className="mx-auto mb-3 grid size-11 place-items-center rounded-full bg-good-tint text-good-ink">
          <CheckCircle2 className="size-5" />
        </span>
        <h2 className="text-base font-semibold text-ink">Password changed</h2>
        <p className="mx-auto mt-1 max-w-sm text-sm text-ink-muted">
          Sign in with your new password. If you use the staff app, open it and sign in there —
          you were signed out everywhere as a precaution.
        </p>
        <Button className="mt-5" onClick={() => router.push("/login")}>
          Go to sign in
        </Button>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      className="rounded-card border border-line bg-surface p-6"
    >
      <h2 className="text-base font-semibold text-ink">Choose a new password</h2>
      <p className="mt-0.5 text-sm text-ink-muted">
        At least 8 characters, with an upper-case letter, a lower-case letter and a number.
      </p>

      <div className="mt-5 space-y-4">
        <div>
          <label htmlFor="newPassword" className="mb-1.5 block text-[13px] font-medium text-ink-2">
            New password
          </label>
          <div className="relative">
            <Input
              id="newPassword"
              type={show ? "text" : "password"}
              autoComplete="new-password"
              {...register("newPassword")}
            />
            <button
              type="button"
              onClick={() => setShow((v) => !v)}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-muted hover:text-ink"
              aria-label={show ? "Hide password" : "Show password"}
            >
              {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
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
      </div>

      <Button type="submit" className="mt-6 w-full" disabled={submitting}>
        {submitting ? <Loader2 className="size-4 animate-spin" /> : <KeyRound className="size-4" />}
        Set new password
      </Button>

      <p className="mt-4 text-center text-xs text-ink-muted">
        Remembered it?{" "}
        <Link href="/login" className="font-medium text-brand-deep hover:underline">
          Back to sign in
        </Link>
      </p>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-surface-2 px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-6 flex justify-center">
          <Logo />
        </div>
        {/* useSearchParams needs a Suspense boundary during prerender. */}
        <React.Suspense
          fallback={<div className="rounded-card border border-line bg-surface p-6 text-center text-sm text-ink-muted">Loading…</div>}
        >
          <ResetForm />
        </React.Suspense>
      </div>
    </div>
  );
}
