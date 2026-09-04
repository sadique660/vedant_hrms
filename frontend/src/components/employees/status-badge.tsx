import {
  CheckCircle2,
  Clock3,
  LogOut,
  Ban,
  Plane,
  Hourglass,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { EmployeeStatus } from "@/types";

/** Each status pairs a reserved color with an icon AND a label — never color alone. */
const META: Record<
  EmployeeStatus,
  { label: string; variant: "good" | "warning" | "critical" | "info" | "default"; icon: LucideIcon }
> = {
  ACTIVE: { label: "Active", variant: "good", icon: CheckCircle2 },
  PROBATION: { label: "Probation", variant: "warning", icon: Hourglass },
  NOTICE_PERIOD: { label: "Notice period", variant: "warning", icon: Clock3 },
  ON_LEAVE: { label: "On leave", variant: "info", icon: Plane },
  RESIGNED: { label: "Resigned", variant: "default", icon: LogOut },
  TERMINATED: { label: "Terminated", variant: "critical", icon: Ban },
};

export function EmployeeStatusBadge({ status }: { status: EmployeeStatus }) {
  const meta = META[status] ?? META.ACTIVE;
  const Icon = meta.icon;
  return (
    <Badge variant={meta.variant}>
      <Icon className="size-3" aria-hidden />
      {meta.label}
    </Badge>
  );
}
