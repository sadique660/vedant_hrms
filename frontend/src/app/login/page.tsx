"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Briefcase, Eye, EyeOff, Loader2, LogIn } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { listPublicJobs } from "@/services/recruitment.service";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuthStore } from "@/store/auth.store";
import { getErrorMessage } from "@/lib/api";

const loginSchema = z.object({
  email: z.string().min(1, "Email is required").email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

type LoginValues = z.infer<typeof loginSchema>;

/**
 * Open roles on the sign-in page.
 *
 * Renders nothing at all when there are no vacancies or the API is unreachable
 * — a hiring panel is a nice-to-have and must never get in the way of signing in.
 */
function OpenRoles() {
  const { data: jobs } = useQuery({
    queryKey: ["careers", "jobs", "login"],
    queryFn: listPublicJobs,
    retry: false,
    staleTime: 5 * 60_000,
  });

  if (!jobs || jobs.length === 0) return null;

  return (
    <div className="mt-8 border-t border-white/15 pt-6">
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="flex items-center gap-1.5 text-[13px] font-semibold text-white">
          <Briefcase className="size-3.5" aria-hidden />
          We&apos;re hiring — {jobs.length} open role{jobs.length === 1 ? "" : "s"}
        </p>
        <Link
          href="/careers"
          className="flex items-center gap-1 text-[11px] font-medium text-white/80 hover:text-white hover:underline"
        >
          View all <ArrowRight className="size-3" />
        </Link>
      </div>

      <ul className="space-y-1.5">
        {jobs.slice(0, 3).map((job) => (
          <li key={job.id}>
            <Link
              href={`/careers/${job.id}`}
              className="flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 transition-colors hover:border-white/35 hover:bg-white/10"
            >
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-white">
                {job.title}
              </span>
              <span className="shrink-0 text-[10px] text-white/60">
                {job.isRemote ? "Remote" : job.officeLocation?.city ?? "On-site"}
              </span>
              <ArrowRight className="size-3 shrink-0 text-white/50" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function LoginPage() {
  const router = useRouter();
  const login = useAuthStore((state) => state.login);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const isLoading = useAuthStore((state) => state.isLoading);

  const [showPassword, setShowPassword] = React.useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  // Already signed in — skip the form.
  React.useEffect(() => {
    if (!isLoading && isAuthenticated) router.replace("/dashboard");
  }, [isLoading, isAuthenticated, router]);

  const onSubmit = async (values: LoginValues) => {
    try {
      const user = await login(values.email, values.password);
      toast.success("Signed in successfully");
      router.replace(user.mustChangePassword ? "/change-password" : "/dashboard");
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not sign you in"));
    }
  };

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      {/* Brand panel */}
      <div className="relative hidden overflow-hidden bg-brand-deep p-10 lg:flex lg:flex-col lg:justify-between">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-white/10 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-32 -left-16 size-96 rounded-full bg-white/5 blur-3xl"
        />

        {/* onDark: this panel is dark in both themes. */}
        <div className="relative">
          <Logo height={42} onDark priority />
        </div>

        <div className="relative max-w-md">
          <h2 className="text-3xl font-semibold leading-tight tracking-tight text-white">
            Everything your HR team runs on, in one place.
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-white/70">
            GPS-verified attendance, leave workflows, payroll with statutory
            compliance, and a full audit trail — built for teams that need it to
            just work.
          </p>

          {/* Open roles, straight from the careers API — no auth needed. */}
          <OpenRoles />
        </div>

        <p className="relative text-xs text-white/50">
          © {new Date().getFullYear()} Vedant Technologies Pvt. Ltd.
        </p>
      </div>

      {/* Form panel */}
      <div className="flex items-center justify-center bg-plane px-5 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <Logo height={34} />
          </div>

          <div className="mb-4 lg:hidden">
            <Link href="/careers" className="flex items-center gap-1.5 text-xs font-medium text-brand-strong hover:underline">
              <Briefcase className="size-3.5" aria-hidden />
              See open roles
            </Link>
          </div>

          <h1 className="text-2xl font-semibold tracking-tight text-ink">Sign in</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Use your work email to access your workspace.
          </p>

          <form onSubmit={handleSubmit(onSubmit)} className="mt-7 space-y-4" noValidate>
            <div>
              <label htmlFor="email" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                Work email
              </label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="you@vedanthr.local"
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? "email-error" : undefined}
                {...register("email")}
              />
              {errors.email && (
                <p id="email-error" className="mt-1.5 text-xs text-critical-ink">
                  {errors.email.message}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="password" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                Password
              </label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="••••••••"
                  className="pr-10"
                  aria-invalid={Boolean(errors.password)}
                  aria-describedby={errors.password ? "password-error" : undefined}
                  {...register("password")}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-ink-muted transition-colors hover:bg-surface-3 hover:text-ink"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              {errors.password && (
                <p id="password-error" className="mt-1.5 text-xs text-critical-ink">
                  {errors.password.message}
                </p>
              )}
            </div>

            <div className="flex justify-end">
              <a
                href="/forgot-password"
                className="text-xs font-medium text-brand-strong hover:underline"
              >
                Forgot password?
              </a>
            </div>

            <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Signing in…
                </>
              ) : (
                <>
                  <LogIn className="size-4" />
                  Sign in
                </>
              )}
            </Button>
          </form>

          {process.env.NODE_ENV === "development" && (
            <div className="mt-7 rounded-lg border border-line bg-surface p-3">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                Seeded demo logins
              </p>
              <ul className="space-y-1 text-[11px] text-ink-2">
                <li className="flex justify-between gap-3">
                  <span>superadmin@vedanthr.local</span>
                  <span className="font-mono text-ink-muted">SuperAdmin@123</span>
                </li>
                <li className="flex justify-between gap-3">
                  <span>hr@vedanthr.local</span>
                  <span className="font-mono text-ink-muted">HrAdmin@123</span>
                </li>
                <li className="flex justify-between gap-3">
                  <span>jordan.lee@vedanthr.local</span>
                  <span className="font-mono text-ink-muted">Employee@123</span>
                </li>
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
