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
 * Two files, not one filtered file. The supplied artwork has a dark grey
 * wordmark that all but disappears on a dark surface, and the trick that used
 * to stand in for a second asset — `invert` to lift the wordmark, then
 * `hue-rotate(180deg)` to undo what the inversion did to the arrow — could not
 * put the arrow back where it started: #f58220 came out #cd5a00, a burnt brown
 * that is not the company's colour. `logo-img-dark.png` is the same artwork
 * with the wordmark lifted to white and the arrow left exactly alone.
 */
export function Logo({
  height = 28,
  onDark = false,
  className,
  priority = false,
}: LogoProps) {
  const common = {
    alt: "Vedant Asset Partners",
    width: LOGO_W,
    height: LOGO_H,
    priority,
    style: { height, width: "auto" as const },
  };

  // A surface that is dark in both themes only ever wants the light artwork.
  if (onDark) {
    return (
      <Image
        {...common}
        src="/logo-img-dark.png"
        className={cn("select-none", className)}
      />
    );
  }

  /*
   * Both are rendered and the theme picks one, rather than reading the theme in
   * JS: the theme class is applied on the client, so a component that branched
   * on it would flash the wrong logo on first paint.
   */
  return (
    <>
      <Image
        {...common}
        src="/logo-img.png"
        className={cn("select-none dark:hidden", className)}
      />
      <Image
        {...common}
        src="/logo-img-dark.png"
        className={cn("hidden select-none dark:block", className)}
      />
    </>
  );
}
