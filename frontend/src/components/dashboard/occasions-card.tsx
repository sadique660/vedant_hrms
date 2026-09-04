"use client";

import { Cake, PartyPopper } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { formatDateShort, getInitials } from "@/lib/format";
import type { BirthdayEntry } from "@/types";

interface OccasionsCardProps {
  entries: BirthdayEntry[];
}

function isToday(iso: string) {
  return iso === new Date().toISOString().slice(0, 10);
}

export function OccasionsCard({ entries }: OccasionsCardProps) {
  return (
    <Card className="flex h-full flex-col">
      <CardHeader>
        <div>
          <CardTitle>Birthdays &amp; Anniversaries</CardTitle>
          <p className="mt-0.5 text-xs text-ink-muted">Next 7 days</p>
        </div>
      </CardHeader>

      <CardContent className="flex-1">
        {entries.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 py-8 text-center">
            <span className="grid size-10 place-items-center rounded-full bg-surface-3 text-ink-muted">
              <Cake className="size-5" />
            </span>
            <p className="text-sm font-medium text-ink">Nothing coming up</p>
            <p className="text-xs text-ink-muted">
              No birthdays or work anniversaries in the next week.
            </p>
          </div>
        ) : (
          <ul className="space-y-2.5">
            {entries.slice(0, 6).map((entry) => {
              const isBirthday = entry.occasion === "BIRTHDAY";
              const Icon = isBirthday ? Cake : PartyPopper;
              const today = isToday(entry.date);

              return (
                <li
                  key={`${entry.id}-${entry.occasion}`}
                  className="flex items-center gap-3 rounded-lg px-1 py-1"
                >
                  <Avatar className="size-8">
                    {entry.photoUrl && <AvatarImage src={entry.photoUrl} alt="" />}
                    <AvatarFallback>{getInitials(entry.fullName)}</AvatarFallback>
                  </Avatar>

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-ink">{entry.fullName}</p>
                    <p className="flex items-center gap-1 truncate text-[11px] text-ink-muted">
                      <Icon className="size-3 shrink-0" aria-hidden />
                      {isBirthday
                        ? "Birthday"
                        : `${entry.years} year${entry.years === 1 ? "" : "s"} at VedantHR`}
                    </p>
                  </div>

                  <Badge variant={today ? "brand" : "default"} className="shrink-0">
                    {today ? "Today" : formatDateShort(entry.date)}
                  </Badge>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
