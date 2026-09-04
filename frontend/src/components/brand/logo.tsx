import Image from "next/image";
import { cn } from "@/lib/utils";

/** Natural size of public/logo-img.png — 4:1. */
const LOGO_W = 332;
const LOGO_H = 83;

interface LogoProps {
  /** Rendered height in px. Width follows the 4:1 aspect ratio. */
  height?: number;
  /**
   * Force the light treatment for a surface that is dark in BOTH themes — the
   * login page's brand panel, for instance. `dark:` variants won't fire there,
   * because the page can still be in light mode.
   */
  onDark?: boolean;
  className?: string;
  priority?: boolean;
}

/**
 * The official Vedant Asset Partners lockup.
 *
 * The artwork's wordmark is dark grey, which all but disappears on the dark
 * surface. `invert` lifts it to light grey, and `hue-rotate(180deg)` puts the
 * orange arrow back to orange after the inversion flips it to blue — the two
 * together keep both halves legible without needing a second asset file.
 *
 * If a dedicated dark-mode file ever lands (e.g. logo-img-dark.png), drop the
 * filter classes and swap the src on `.dark` instead.
 */
export function Logo({
  height = 28,
  onDark = false,
  className,
  priority = false,
}: LogoProps) {
  return (
    <Image
      src="/logo-img.png"
      alt="Vedant Asset Partners"
      width={LOGO_W}
      height={LOGO_H}
      priority={priority}
      style={{ height, width: "auto" }}
      className={cn(
        "select-none",
        onDark ? "invert hue-rotate-180" : "dark:invert dark:hue-rotate-180",
        className,
      )}
    />
  );
}
