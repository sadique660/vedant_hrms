"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  Briefcase,
  MapPin,
  Clock,
  ArrowRight,
  Wifi,
  ArrowLeft,
  IndianRupee,
  TriangleAlert,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { listPublicJobs } from "@/services/recruitment.service";
import { formatCurrencyCompact, humanizeEnum } from "@/lib/format";

/** Public careers listing — no authentication, no app shell. */
export default function CareersPage() {
  const { data: jobs, isLoading, isError, refetch } = useQuery({
    queryKey: ["careers", "jobs"],
    queryFn: listPublicJobs,
    retry: 1,
  });

  return (
    <div className="min-h-dvh bg-plane">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-5 py-4">
          <Logo height={30} priority />
          <Button variant="outline" size="sm" asChild>
            <Link href="/login">
              Employee sign in
              <ArrowRight className="size-3.5" />
            </Link>
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-5 py-10">
        <div className="mb-8">
          <h1 className="text-3xl font-semibold tracking-tight text-ink">Open positions</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-2">
            We&apos;re growing. If something below fits, we&apos;d like to hear from you — every
            application is read by a person.
          </p>
        </div>

        {isLoading && (
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, index) => (
              <Skeleton key={index} className="h-[132px] rounded-card" />
            ))}
          </div>
        )}

        {/*
          An unreachable API must not render as an empty page — "no roles open"
          and "we couldn't load the roles" mean very different things to someone
          deciding whether to come back.
        */}
        {isError && (
          <Card>
            <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
              <span className="grid size-11 place-items-center rounded-full bg-critical-tint text-critical-ink">
                <TriangleAlert className="size-5" />
              </span>
              <p className="text-sm font-semibold text-ink">We couldn&apos;t load our open roles</p>
              <p className="max-w-sm text-xs text-ink-muted">
                Something went wrong at our end — this isn&apos;t a sign that we aren&apos;t
                hiring. Please try again in a moment.
              </p>
              <Button size="sm" variant="outline" className="mt-1" onClick={() => refetch()}>
                Try again
              </Button>
            </CardContent>
          </Card>
        )}

        {jobs && jobs.length === 0 && (
          <Card>
            <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
              <span className="grid size-11 place-items-center rounded-full bg-surface-3 text-ink-muted">
                <Briefcase className="size-5" />
              </span>
              <p className="text-sm font-semibold text-ink">No open roles right now</p>
              <p className="max-w-sm text-xs text-ink-muted">
                We aren&apos;t hiring at the moment, but do check back — this page updates as soon
                as a role opens.
              </p>
            </CardContent>
          </Card>
        )}

        <div className="space-y-3">
          {jobs?.map((job) => (
            <Link key={job.id} href={`/careers/${job.id}`} className="block">
              <Card className="transition-colors hover:border-brand">
                <CardContent className="pt-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <h2 className="text-[17px] font-semibold text-ink">{job.title}</h2>
                      {job.summary && (
                        <p className="mt-1 line-clamp-2 text-[13px] leading-relaxed text-ink-2">
                          {job.summary}
                        </p>
                      )}

                      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-ink-muted">
                        {job.department && (
                          <span className="flex items-center gap-1">
                            <Briefcase className="size-3" aria-hidden />
                            {job.department.name}
                          </span>
                        )}
                        <span className="flex items-center gap-1">
                          <Clock className="size-3" aria-hidden />
                          {humanizeEnum(job.employmentType)}
                        </span>
                        {job.isRemote ? (
                          <span className="flex items-center gap-1">
                            <Wifi className="size-3" aria-hidden />
                            Remote
                          </span>
                        ) : (
                          job.officeLocation && (
                            <span className="flex items-center gap-1">
                              <MapPin className="size-3" aria-hidden />
                              {job.officeLocation.city ?? job.officeLocation.name}
                            </span>
                          )
                        )}
                        {job.minExperienceYears !== null && (
                          <span>
                            {job.minExperienceYears}
                            {job.maxExperienceYears ? `–${job.maxExperienceYears}` : "+"} yrs
                          </span>
                        )}
                        {job.showSalary && job.minSalary && (
                          <span className="flex items-center gap-1 text-brand-deep">
                            <IndianRupee className="size-3" aria-hidden />
                            {formatCurrencyCompact(job.minSalary).replace("₹", "")} –{" "}
                            {formatCurrencyCompact(job.maxSalary ?? job.minSalary).replace("₹", "")}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col items-end gap-2">
                      <Badge variant="brand">
                        {job.openingsRemaining} opening{job.openingsRemaining === 1 ? "" : "s"}
                      </Badge>
                      <span className="font-mono text-[10px] text-ink-muted">{job.code}</span>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
        </div>

        <p className="mt-10 flex items-center gap-1.5 text-xs text-ink-muted">
          <ArrowLeft className="size-3" aria-hidden />
          <Link href="/login" className="hover:underline">
            Already work here? Sign in
          </Link>
        </p>
      </main>
    </div>
  );
}
