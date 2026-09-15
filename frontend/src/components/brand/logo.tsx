import Image from "next/image";
import { cn } from "@/lib/utils";

/*
 * Imported rather than referenced by path, so the URL carries a hash of the
 * file's contents.
 *
 * A plain "/logo-img.png" keeps the same URL when the artwork is replaced, and
 * the optimiser serves it with `max-age=14400` - so a new logo goes out, and
 * for the next four hours everyone who has been on the site still sees the old
 * one and reasonably concludes the deploy did not work. Hashed URLs change
 * whenever the bytes do, so there is nothing stale to serve.
 *
 * The import also carries the artwork's real dimensions, which is why this
 * file no longer states them.
 */
import logoLight from "../../../public/logo-img.png";
import logoDark from "../../../public/logo-img-dark.png";

interface LogoProps {
  /** Rendered height in px. Width follows the artwork's aspect ratio. */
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
 * The official Vedant Asset lockup.
 *
 * Two files, not one filtered file. The supplied artwork has a dark grey
 * wordmark that all but disappears on a dark surface, and the trick that used
 * to stand in for a second asset — `invert` to lift the wordmark, then
 * `hue-rotate(180deg)` to undo what the inversion did to the arrow — could not
 * put the arrow back where it started: #f58220 came out #cd5a00, a burnt brown
 * that is not the company's colour.
 *
 * `logo-img-dark.png` is the same artwork with the wordmark lifted to white and
 * the arrow left exactly alone. It is generated, not drawn — run
 * `node scripts/build-dark-logo.js` after replacing the artwork.
 */
export function Logo({
  height = 28,
  onDark = false,
  className,
  priority = false,
}: LogoProps) {
  const common = {
    alt: "Vedant Asset",
    priority,
    style: { height, width: "auto" as const },
  };

  // A surface that is dark in both themes only ever wants the light artwork.
  if (onDark) {
    return <Image {...common} src={logoDark} className={cn("select-none", className)} />;
  }

  /*
   * Both are rendered and the theme picks one, rather than reading the theme in
   * JS: the theme class is applied on the client, so a component that branched
   * on it would flash the wrong logo on first paint.
   */
  return (
    <>
      <Image {...common} src={logoLight} className={cn("select-none dark:hidden", className)} />
      <Image {...common} src={logoDark} className={cn("hidden select-none dark:block", className)} />
    </>
  );
}
