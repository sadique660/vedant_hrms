import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/**
 * Status variants pair a reserved status color with a text label — a badge
 * never conveys state by color alone.
 */
const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium leading-5 whitespace-nowrap",
  {
    variants: {
      variant: {
        default: "bg-surface-3 text-ink-2",
        brand: "bg-brand-tint text-brand-deep",
        good: "bg-good-tint text-good-ink",
        warning: "bg-warning-tint text-warning-ink",
        critical: "bg-critical-tint text-critical-ink",
        info: "bg-info-tint text-info",
        outline: "border border-line text-ink-2",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
