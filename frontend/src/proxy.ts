import { NextResponse, type NextRequest } from "next/server";

/**
 * Next 16 renamed middleware to proxy. This runs an OPTIMISTIC redirect only.
 *
 * The `vh_session` cookie carries no credential — it is a "a session probably
 * exists" marker set by the client on login. Real enforcement lives in the API
 * (JWT + RBAC on every request) and in the (app) layout guard. Do not add
 * authorization decisions here.
 */
/**
 * `/careers` is public for a different reason to the rest: candidates have no
 * account at all and never will. It is also excluded from the signed-in
 * redirect below — an employee browsing open roles should stay there rather
 * than be bounced to the dashboard.
 */
const PUBLIC_ROUTES = ["/login", "/forgot-password", "/reset-password", "/careers"];

/** Public routes that a signed-in user may still visit. */
const ALSO_FOR_SIGNED_IN = ["/careers"];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const hasSession = request.cookies.get("vh_session")?.value === "1";
  const isPublic = PUBLIC_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`),
  );

  if (!hasSession && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    // Preserve the intended destination so login can return the user to it.
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  const staysPublic = ALSO_FOR_SIGNED_IN.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`),
  );

  if (hasSession && isPublic && !staysPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  // Without a matcher this would also intercept _next/static and public assets,
  // which would block CSS and JS from loading.
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
