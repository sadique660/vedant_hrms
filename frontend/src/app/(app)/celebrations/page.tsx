"use client";

import * as React from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  CalendarDays,
  Heart,
  Loader2,
  PartyPopper,
  Pencil,
  Plus,
  Repeat,
  Trash2,
  X,
} from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { apiGet, apiPost, apiPut, apiDelete, getErrorMessage } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useAuthStore } from "@/store/auth.store";

interface Celebration {
  id: string;
  title: string;
  date: string;
  description: string | null;
  emoji: string | null;
  isRecurring: boolean;
  isActive: boolean;
  _count?: { wishes: number };
}

/** The same set the app offers, so a celebration cannot carry an odd one. */
const EMOJI_CHOICES = ["🎉", "🥳", "🎂", "🎁", "🎈", "🏆", "✨", "🌟", "🙌", "💐", "🍰", "🎊"];

const schema = z.object({
  title: z.string().trim().min(2, "Give it a name").max(160),
  date: z.string().min(1, "Pick a date"),
  emoji: z.string().trim().max(16).optional().or(z.literal("")),
  description: z.string().trim().max(2000).optional().or(z.literal("")),
  isRecurring: z.boolean(),
});

type Values = z.infer<typeof schema>;

export default function CelebrationsPage() {
  const isAdmin = useAuthStore((state) => state.isAdmin());
  const queryClient = useQueryClient();
  const [editing, setEditing] = React.useState<Celebration | null>(null);
  const [open, setOpen] = React.useState(false);

  const query = useQuery({
    queryKey: ["celebrations", "custom"],
    queryFn: () => apiGet<Celebration[]>("/celebrations/custom"),
    enabled: isAdmin,
  });

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { title: "", date: "", emoji: "🎉", description: "", isRecurring: true },
  });

  const emoji = watch("emoji");

  const startAdd = () => {
    setEditing(null);
    reset({ title: "", date: "", emoji: "🎉", description: "", isRecurring: true });
    setOpen(true);
  };

  const startEdit = (celebration: Celebration) => {
    setEditing(celebration);
    reset({
      title: celebration.title,
      date: celebration.date.slice(0, 10),
      emoji: celebration.emoji ?? "",
      description: celebration.description ?? "",
      isRecurring: celebration.isRecurring,
    });
    setOpen(true);
  };

  const save = useMutation({
    mutationFn: (values: Values) => {
      const body = {
        title: values.title,
        date: values.date,
        emoji: values.emoji || undefined,
        description: values.description || undefined,
        isRecurring: values.isRecurring,
      };
      return editing
        ? apiPut(`/celebrations/custom/${editing.id}`, body)
        : apiPost("/celebrations/custom", body);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["celebrations"] });
      toast.success(editing ? "Celebration updated" : "Celebration added");
      setOpen(false);
      setEditing(null);
    },
    onError: (error) => toast.error(getErrorMessage(error, "Could not save the celebration")),
  });

  const remove = useMutation({
    mutationFn: (id: string) => apiDelete<{ hidden: boolean }>(`/celebrations/custom/${id}`),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["celebrations"] });
      toast.success(
        result?.hidden
          ? "Hidden from the app — the wishes on it were kept"
          : "Celebration deleted",
      );
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  });

  if (!isAdmin) {
    return (
      <Card>
        <CardContent className="py-14 text-center">
          <p className="text-sm font-semibold text-ink">Celebrations are managed by HR</p>
        </CardContent>
      </Card>
    );
  }

  const celebrations = query.data ?? [];

  return (
    <div className="flex min-h-full flex-col">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink">Celebrations</h1>
          <p className="mt-0.5 text-sm text-ink-muted">
            Company days staff can wish each other on. Birthdays and work anniversaries appear
            automatically from employee records — these are the ones you declare.
          </p>
        </div>
        {/* Explicitly a button: the shared Button defaults to submit, which is
            wrong for anything that only opens a form. */}
        <Button type="button" onClick={startAdd}>
          <Plus className="size-4" />
          Add celebration
        </Button>
      </div>

      {open && (
        <Card className="mb-4">
          <CardHeader className="flex-row items-center justify-between gap-3">
            <CardTitle className="flex items-center gap-2">
              <PartyPopper className="size-4 text-ink-muted" aria-hidden />
              {editing ? `Edit ${editing.title}` : "New celebration"}
            </CardTitle>
            <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
              <X className="size-4" />
            </Button>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit((values) => save.mutate(values))} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="title" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                    Name <span className="text-critical-ink">*</span>
                  </label>
                  <Input id="title" placeholder="Organisation Annual Day" {...register("title")} />
                  {errors.title && (
                    <p className="mt-1 text-xs text-critical-ink">{errors.title.message}</p>
                  )}
                </div>
                <div>
                  <label htmlFor="date" className="mb-1.5 block text-[13px] font-medium text-ink-2">
                    Date <span className="text-critical-ink">*</span>
                  </label>
                  <Input id="date" type="date" {...register("date")} />
                  {errors.date && (
                    <p className="mt-1 text-xs text-critical-ink">{errors.date.message}</p>
                  )}
                </div>
              </div>

              <div>
                <span className="mb-1.5 block text-[13px] font-medium text-ink-2">Icon</span>
                <div className="flex flex-wrap gap-2">
                  {EMOJI_CHOICES.map((choice) => (
                    <button
                      key={choice}
                      type="button"
                      onClick={() => setValue("emoji", choice, { shouldDirty: true })}
                      className={`grid size-10 place-items-center rounded-lg border text-lg transition-colors ${
                        emoji === choice
                          ? "border-brand-strong bg-brand-tint"
                          : "border-line bg-surface hover:border-brand"
                      }`}
                      aria-label={`Use ${choice}`}
                    >
                      {choice}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="description"
                  className="mb-1.5 block text-[13px] font-medium text-ink-2"
                >
                  Description
                </label>
                <Input
                  id="description"
                  placeholder="What the day is about"
                  {...register("description")}
                />
              </div>

              <label className="flex cursor-pointer items-center gap-2.5">
                <input type="checkbox" className="size-4 accent-brand-strong" {...register("isRecurring")} />
                <span className="text-[13px] text-ink-2">
                  Happens every year on this date
                  {/*
                    Off means a one-off: once the day passes it drops out of the
                    app rather than reappearing next year.
                  */}
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-1">
                <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={save.isPending}>
                  {save.isPending && <Loader2 className="size-4 animate-spin" />}
                  {editing ? "Save changes" : "Add celebration"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {query.isLoading ? (
        <Skeleton className="h-[220px] rounded-card" />
      ) : celebrations.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center">
            <span className="grid size-11 place-items-center rounded-full bg-surface-3 text-ink-muted">
              <PartyPopper className="size-5" />
            </span>
            <p className="text-sm font-semibold text-ink">No company celebrations yet</p>
            <p className="max-w-sm text-xs text-ink-muted">
              Add your annual day or any other date the whole company marks. Birthdays and work
              anniversaries already appear on their own.
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="divide-y divide-line p-0">
            {celebrations.map((celebration) => (
              <div key={celebration.id} className="flex items-center gap-4 px-5 py-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-surface-3 text-lg">
                  {celebration.emoji || "🎉"}
                </span>

                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-[13px] font-medium text-ink">
                    {celebration.title}
                    {celebration.isRecurring && (
                      <span className="inline-flex items-center gap-1 rounded bg-surface-3 px-1.5 py-px text-[10px] text-ink-muted">
                        <Repeat className="size-2.5" aria-hidden />
                        Yearly
                      </span>
                    )}
                    {!celebration.isActive && <Badge variant="warning">Hidden</Badge>}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-3 text-[11px] text-ink-muted">
                    <span className="inline-flex items-center gap-1">
                      <CalendarDays className="size-3" aria-hidden />
                      {formatDate(celebration.date)}
                    </span>
                    {(celebration._count?.wishes ?? 0) > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <Heart className="size-3" aria-hidden />
                        {celebration._count?.wishes} wish
                        {celebration._count?.wishes === 1 ? "" : "es"}
                      </span>
                    )}
                    {celebration.description && <span className="truncate">{celebration.description}</span>}
                  </p>
                </div>

                <div className="flex shrink-0 gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => startEdit(celebration)}>
                    <Pencil className="size-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={remove.isPending}
                    onClick={() => {
                      const wished = celebration._count?.wishes ?? 0;
                      const warning = wished
                        ? `${celebration.title} has ${wished} wish${wished === 1 ? "" : "es"} on it. ` +
                          `It will be hidden from the app rather than deleted, so those messages are kept. Continue?`
                        : `Delete ${celebration.title}?`;
                      if (window.confirm(warning)) remove.mutate(celebration.id);
                    }}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
