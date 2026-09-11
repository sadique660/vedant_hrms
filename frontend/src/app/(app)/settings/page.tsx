"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Save, Lock, TriangleAlert, MapPin, Settings as SettingsIcon } from "lucide-react";
import { OfficeSettings } from "@/components/settings/office-settings";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { LeaveTypesPanel } from "@/components/settings/leave-types-panel";
import {
  getOffices,
  getSettings,
  updateSettings,
  type SettingItem,
} from "@/services/settings.service";
import { getErrorMessage } from "@/lib/api";
import { formatRelative } from "@/lib/format";
import { useAuthStore } from "@/store/auth.store";
import { cn } from "@/lib/utils";

type SettingValue = string | number | boolean | null;

/** One editable setting, rendered by its declared type. */
function SettingRow({
  setting,
  value,
  onChange,
}: {
  setting: SettingItem;
  value: SettingValue;
  onChange: (value: SettingValue) => void;
}) {
  const id = `setting-${setting.key}`;
  const disabled = !setting.isEditable;

  return (
    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line py-4 last:border-0">
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
          {setting.label}
          {disabled && <Lock className="size-3 text-ink-muted" aria-label="Locked" />}
        </label>
        {setting.description && (
          <p className="mt-0.5 max-w-lg text-xs text-ink-muted">{setting.description}</p>
        )}
        <p className="mt-1 font-mono text-[10px] text-ink-muted">{setting.key}</p>
      </div>

      <div className="w-full shrink-0 sm:w-64">
        {setting.valueType === "BOOLEAN" ? (
          <label className="flex cursor-pointer items-center gap-2.5">
            <input
              id={id}
              type="checkbox"
              disabled={disabled}
              checked={Boolean(value)}
              onChange={(event) => onChange(event.target.checked)}
              className="size-4 accent-[var(--brand-strong)]"
            />
            <span className="text-[13px] text-ink-2">
              {value ? "Enabled" : "Disabled"}
            </span>
          </label>
        ) : setting.valueType === "NUMBER" ? (
          <Input
            id={id}
            type="number"
            disabled={disabled}
            value={value === null ? "" : String(value)}
            onChange={(event) => onChange(event.target.value === "" ? null : Number(event.target.value))}
          />
        ) : (
          <Input
            id={id}
            disabled={disabled}
            value={value === null ? "" : String(value)}
            onChange={(event) => onChange(event.target.value)}
          />
        )}

        {setting.updatedBy && (
          <p className="mt-1 text-[10px] text-ink-muted">
            Changed by {setting.updatedBy} {formatRelative(setting.updatedAt)}
          </p>
        )}
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const queryClient = useQueryClient();
  const isAdmin = useAuthStore((state) => state.isAdmin());

  const [activeTab, setActiveTab] = React.useState("office");
  const [draft, setDraft] = React.useState<Record<string, SettingValue>>({});

  const { data: groups, isLoading } = useQuery({
    queryKey: ["settings", "grouped"],
    queryFn: getSettings,
    enabled: isAdmin,
  });

  const { data: offices } = useQuery({
    queryKey: ["settings", "offices"],
    queryFn: getOffices,
    enabled: isAdmin,
  });

  const save = useMutation({
    mutationFn: () => updateSettings(draft),
    onSuccess: (result) => {
      toast.success(
        result.updated === 0 ? "No changes to save" : `${result.updated} setting(s) saved`,
      );
      setDraft({});
      void queryClient.invalidateQueries({ queryKey: ["settings"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (error) => toast.error(getErrorMessage(error), { duration: 7000 }),
  });

  if (!isAdmin) {
    return (
      <div className="flex min-h-full flex-col">
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-surface-3 text-ink-muted">
              <Lock className="size-5" />
            </span>
            <p className="text-sm font-semibold text-ink">Settings are restricted</p>
            <p className="max-w-sm text-xs text-ink-muted">
              Only HR administrators can view or change system settings.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const tabs = [
    { key: "office", label: "Office & GPS" },
    ...(groups ?? []).map((group) => ({ key: group.category, label: group.label })),
  ];

  const activeGroup = groups?.find((group) => group.category === activeTab);
  const dirtyCount = Object.keys(draft).length;

  /** Draft value if edited, otherwise the stored one. */
  const valueOf = (setting: SettingItem) =>
    setting.key in draft ? draft[setting.key] : setting.value;

  return (
    <div className="flex min-h-full flex-col">

      <div className="mb-4">
        <h1 className="text-xl font-semibold tracking-tight text-ink">Settings</h1>
        <p className="mt-0.5 text-sm text-ink-muted">
          Office hours, GPS geofence, working days and system rules.
        </p>
      </div>

      {/* Tabs */}
      <div className="mb-4 flex gap-1 overflow-x-auto border-b border-line">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            aria-current={activeTab === tab.key ? "page" : undefined}
            className={cn(
              "-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-[13px] font-medium transition-colors",
              activeTab === tab.key
                ? "border-brand-strong text-brand-deep"
                : "border-transparent text-ink-muted hover:text-ink",
            )}
          >
            {tab.key === "office" && <MapPin className="size-3.5" aria-hidden />}
            {tab.label}
          </button>
        ))}
      </div>

      {isLoading && (
        <div className="space-y-3">
          <Skeleton className="h-[220px] rounded-card" />
          <Skeleton className="h-[220px] rounded-card" />
        </div>
      )}

      {/* Office & GPS */}
      {activeTab === "office" &&
        (offices && offices.length > 0 ? (
          <div className="space-y-6">
            {offices.map((office) => (
              <div key={office.id}>
                {offices.length > 1 && (
                  <p className="mb-2 text-[13px] font-semibold text-ink">
                    {office.name}{" "}
                    <span className="font-mono text-[11px] text-ink-muted">{office.code}</span>
                  </p>
                )}
                <OfficeSettings office={office} />
              </div>
            ))}
          </div>
        ) : (
          !isLoading && (
            <Card>
              <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
                <span className="grid size-11 place-items-center rounded-full bg-surface-3 text-ink-muted">
                  <MapPin className="size-5" />
                </span>
                <p className="text-sm font-semibold text-ink">No office configured</p>
                <p className="max-w-sm text-xs text-ink-muted">
                  Attendance cannot be verified without an office location.
                </p>
              </CardContent>
            </Card>
          )
        ))}

      {/* Key/value groups */}
      {/*
        Which leave types exist is a row-level question, so it cannot come from
        the key/value settings below — but it belongs on this tab, next to the
        allowance that decides which of those days actually get paid.
      */}
      {activeTab === "leave" && (
        <div className="mb-4">
          <LeaveTypesPanel />
        </div>
      )}

      {activeGroup && (
        <>
          <Card>
            <CardHeader>
              <div>
                <CardTitle className="flex items-center gap-2">
                  <SettingsIcon className="size-4 text-ink-muted" aria-hidden />
                  {activeGroup.label}
                </CardTitle>
                {activeGroup.description && (
                  <p className="mt-0.5 text-xs text-ink-muted">{activeGroup.description}</p>
                )}
              </div>
            </CardHeader>

            <CardContent className="pt-0">
              {activeGroup.settings.map((setting) => (
                <SettingRow
                  key={setting.key}
                  setting={setting}
                  value={valueOf(setting)}
                  onChange={(next) =>
                    setDraft((current) => ({ ...current, [setting.key]: next }))
                  }
                />
              ))}
            </CardContent>
          </Card>

          {activeGroup.category === "attendance" && (
            <p className="mt-3 flex items-start gap-1.5 text-[11px] text-ink-muted">
              <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden />
              Turning on <span className="font-mono">attendance.require_selfie</span> will block
              all check-ins — selfie upload is not implemented yet.
            </p>
          )}

          {activeGroup.category === "payroll" && (
            <p className="mt-3 flex items-start gap-1.5 text-[11px] text-ink-muted">
              <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden />
              These rules apply the next time payroll is generated. Runs already marked paid are
              never recalculated.
            </p>
          )}

          {/* Save bar */}
          <div className="sticky bottom-0 mt-4 flex items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 py-3 shadow-[var(--shadow-raised)]">
            <p className="text-xs text-ink-muted">
              {dirtyCount > 0
                ? `${dirtyCount} unsaved change${dirtyCount === 1 ? "" : "s"}.`
                : "All changes saved."}
            </p>
            <div className="flex gap-2">
              <Button variant="outline" disabled={dirtyCount === 0} onClick={() => setDraft({})}>
                Discard
              </Button>
              <Button
                disabled={dirtyCount === 0 || save.isPending}
                onClick={() => save.mutate()}
              >
                {save.isPending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Save className="size-4" />
                )}
                Save changes
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
