"use client";

import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, MapPin, Clock, CalendarDays, Save, ExternalLink, Info } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import {
  updateOffice,
  describeWorkingWeek,
  WEEKDAYS,
  WEEK_PRESETS,
  type OfficeLocation,
  type OfficePayload,
} from "@/services/settings.service";
import { getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";

function Field({
  label,
  htmlFor,
  hint,
  children,
  className,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="mb-1.5 block text-[13px] font-medium text-ink-2">
        {label}
      </label>
      {children}
      {hint && <p className="mt-1 text-[11px] text-ink-muted">{hint}</p>}
    </div>
  );
}

export function OfficeSettings({ office }: { office: OfficeLocation }) {
  const queryClient = useQueryClient();
  const [form, setForm] = React.useState<OfficeLocation>(office);

  // Re-sync when the server sends a newer copy.
  React.useEffect(() => setForm(office), [office]);

  const set = <K extends keyof OfficeLocation>(key: K, value: OfficeLocation[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const dirty = React.useMemo(
    () => JSON.stringify(form) !== JSON.stringify(office),
    [form, office],
  );

  const mutation = useMutation({
    mutationFn: () => {
      const payload: OfficePayload = {
        name: form.name,
        addressLine1: form.addressLine1 ?? undefined,
        city: form.city ?? undefined,
        state: form.state ?? undefined,
        postalCode: form.postalCode ?? undefined,
        latitude: Number(form.latitude),
        longitude: Number(form.longitude),
        radiusMeters: Number(form.radiusMeters),
        shiftStart: form.shiftStart,
        shiftEnd: form.shiftEnd,
        graceMinutes: Number(form.graceMinutes),
        fullDayMinutes: Number(form.fullDayMinutes),
        halfDayMinutes: Number(form.halfDayMinutes),
        timezone: form.timezone,
        weekOffDays: form.weekOffDays,
      };
      return updateOffice(office.id, payload);
    },
    onSuccess: () => {
      toast.success("Office settings saved", {
        description: "The new values apply from the next check-in onward.",
      });
      void queryClient.invalidateQueries({ queryKey: ["settings"] });
      void queryClient.invalidateQueries({ queryKey: ["attendance"] });
      void queryClient.invalidateQueries({ queryKey: ["calendar"] });
    },
    onError: (error) => toast.error(getErrorMessage(error), { duration: 7000 }),
  });

  const toggleDay = (day: number) => {
    const isOff = form.weekOffDays.includes(day);
    const next = isOff
      ? form.weekOffDays.filter((d) => d !== day)
      : [...form.weekOffDays, day].sort((a, b) => a - b);
    // The API refuses an all-off week; block it here so the user sees why.
    if (next.length === 7) {
      toast.error("At least one day must be a working day");
      return;
    }
    set("weekOffDays", next);
  };

  const mapsUrl = `https://www.google.com/maps?q=${form.latitude},${form.longitude}`;

  return (
    <div className="space-y-4">
      {/* GPS */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <MapPin className="size-4 text-ink-muted" aria-hidden />
              GPS geofence
            </CardTitle>
            <p className="mt-0.5 text-xs text-ink-muted">
              Check-in is rejected outside this radius.
            </p>
          </div>
          {office.employeeCount !== undefined && (
            <Badge variant="outline">{office.employeeCount} employees</Badge>
          )}
        </CardHeader>

        <CardContent>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Latitude" htmlFor="lat" hint="-90 to 90">
              <Input
                id="lat"
                type="number"
                step="any"
                value={form.latitude}
                onChange={(e) => set("latitude", Number(e.target.value))}
                className="font-mono"
              />
            </Field>
            <Field label="Longitude" htmlFor="lon" hint="-180 to 180">
              <Input
                id="lon"
                type="number"
                step="any"
                value={form.longitude}
                onChange={(e) => set("longitude", Number(e.target.value))}
                className="font-mono"
              />
            </Field>
            <Field
              label="Radius (metres)"
              htmlFor="radius"
              hint={`Effective max ${Number(form.radiusMeters) + Math.min(50, Number(form.radiusMeters) * 0.5)}m with GPS slack`}
            >
              <Input
                id="radius"
                type="number"
                min={10}
                max={5000}
                value={form.radiusMeters}
                onChange={(e) => set("radiusMeters", Number(e.target.value))}
              />
            </Field>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-3">
            <a
              href={mapsUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-brand-strong hover:underline"
            >
              <ExternalLink className="size-3" aria-hidden />
              Verify this point on Google Maps
            </a>
            <p className="flex items-start gap-1.5 text-[11px] text-ink-muted">
              <Info className="mt-0.5 size-3 shrink-0" aria-hidden />
              A device&apos;s reported GPS accuracy is added to the radius, capped at 50m and at
              half the radius — so a tight fence can&apos;t be doubled by a weak fix.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Shift */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <Clock className="size-4 text-ink-muted" aria-hidden />
              Office hours
            </CardTitle>
            <p className="mt-0.5 text-xs text-ink-muted">
              Drives late marking, half days and overtime.
            </p>
          </div>
        </CardHeader>

        <CardContent>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Field label="Shift start" htmlFor="shiftStart">
              <Input
                id="shiftStart"
                type="time"
                value={form.shiftStart}
                onChange={(e) => set("shiftStart", e.target.value)}
              />
            </Field>
            <Field label="Shift end" htmlFor="shiftEnd">
              <Input
                id="shiftEnd"
                type="time"
                value={form.shiftEnd}
                onChange={(e) => set("shiftEnd", e.target.value)}
              />
            </Field>
            <Field
              label="Grace (minutes)"
              htmlFor="grace"
              hint="Arrive within this and you're on time"
            >
              <Input
                id="grace"
                type="number"
                min={0}
                max={240}
                value={form.graceMinutes}
                onChange={(e) => set("graceMinutes", Number(e.target.value))}
              />
            </Field>
            <Field label="Timezone" htmlFor="tz">
              <Input
                id="tz"
                value={form.timezone}
                onChange={(e) => set("timezone", e.target.value)}
                className="font-mono text-xs"
              />
            </Field>
          </div>

          <Separator className="my-4" />

          <div className="grid grid-cols-2 gap-4">
            <Field
              label="Full day (minutes worked)"
              htmlFor="fullDay"
              hint={`${(Number(form.fullDayMinutes) / 60).toFixed(1)} hours`}
            >
              <Input
                id="fullDay"
                type="number"
                min={60}
                max={1440}
                value={form.fullDayMinutes}
                onChange={(e) => set("fullDayMinutes", Number(e.target.value))}
              />
            </Field>
            <Field
              label="Half day (minutes worked)"
              htmlFor="halfDay"
              hint="Below this, the day is not payable"
            >
              <Input
                id="halfDay"
                type="number"
                min={30}
                max={1440}
                value={form.halfDayMinutes}
                onChange={(e) => set("halfDayMinutes", Number(e.target.value))}
              />
            </Field>
          </div>
        </CardContent>
      </Card>

      {/* Working days */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <CalendarDays className="size-4 text-ink-muted" aria-hidden />
              Working days
            </CardTitle>
            <p className="mt-0.5 text-xs text-ink-muted">
              Currently{" "}
              <span className="font-medium text-ink-2">
                {describeWorkingWeek(form.weekOffDays)}
              </span>
            </p>
          </div>
        </CardHeader>

        <CardContent>
          <div className="mb-4 flex flex-wrap gap-2">
            {WEEK_PRESETS.map((preset) => {
              const active =
                JSON.stringify(preset.weekOffDays) === JSON.stringify(form.weekOffDays);
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => set("weekOffDays", preset.weekOffDays)}
                  className={cn(
                    "rounded-lg border px-3 py-2 text-left text-xs transition-colors",
                    active
                      ? "border-brand bg-brand-tint text-brand-deep"
                      : "border-line bg-surface text-ink-2 hover:bg-surface-2",
                  )}
                >
                  <span className="block font-medium">{preset.label}</span>
                  <span className="block text-[10px] text-ink-muted">{preset.description}</span>
                </button>
              );
            })}
          </div>

          <p className="mb-2 text-[11px] uppercase tracking-wider text-ink-muted">
            Or pick individual working days
          </p>
          <div className="flex flex-wrap gap-1.5">
            {WEEKDAYS.map((day) => {
              const isWorking = !form.weekOffDays.includes(day.value);
              return (
                <button
                  key={day.value}
                  type="button"
                  onClick={() => toggleDay(day.value)}
                  aria-pressed={isWorking}
                  className={cn(
                    "min-w-[3.5rem] rounded-lg border px-3 py-2 text-xs font-medium transition-colors",
                    isWorking
                      ? "border-brand/40 bg-brand-tint text-brand-deep"
                      : "border-line bg-surface-3 text-ink-muted line-through",
                  )}
                >
                  {day.short}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[11px] text-ink-muted">
            Highlighted days are working days. Week-offs are auto-marked as WEEK_OFF and paid.
          </p>
        </CardContent>
      </Card>

      {/* Save bar */}
      <div className="sticky bottom-0 -mx-1 flex items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 py-3 shadow-[var(--shadow-raised)]">
        <p className="text-xs text-ink-muted">
          {dirty ? "You have unsaved changes." : "All changes saved."}
        </p>
        <div className="flex gap-2">
          <Button variant="outline" disabled={!dirty} onClick={() => setForm(office)}>
            Discard
          </Button>
          <Button disabled={!dirty || mutation.isPending} onClick={() => mutation.mutate()}>
            {mutation.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Save className="size-4" />
            )}
            Save changes
          </Button>
        </div>
      </div>
    </div>
  );
}
