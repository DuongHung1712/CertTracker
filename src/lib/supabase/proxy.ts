import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isCronPath } from "@/lib/cron-path";
import { getPublicEnv } from "@/lib/env";
import { safeNextPath } from "@/lib/safe-next-path";
import type { Database } from "@/types/database";

const PUBLIC_PATHS = ["/login"];
// Skipped by the session check: a "use server" module imported into the /set-password tree would bypass it (only signIn, signOut and setPassword are reachable there today).
const SET_PASSWORD_PATH = "/set-password";
const HEALTH_PATH = "/api/health";
const SESSION_MISSING = "AuthSessionMissingError";

// Name and message only: never the request, a cookie or a token.
function logAuthFailure(error: unknown) {
  const { name, message } = error instanceof Error ? error : { name: "UnknownError", message: "non-Error value thrown" };
  console.error(`[proxy] auth check failed: ${name}: ${message}`);
}

// auth-js mostly returns `{ error }` instead of throwing; a visitor with no session is normal, not a failure.
function logReturnedAuthError(error: Error | null) {
  if (error && error.name !== SESSION_MISSING) logAuthFailure(error);
}

export async function updateSession(request: NextRequest) {
  // Authenticated inside by CRON_SECRET or the link's one-time token, or unauthenticated container health probe; no session, no login redirect (and no /dashboard bounce).
  if (
    isCronPath(request.nextUrl.pathname) ||
    request.nextUrl.pathname === SET_PASSWORD_PATH ||
    request.nextUrl.pathname === HEALTH_PATH
  ) {
    return NextResponse.next({ request });
  }

  let response = NextResponse.next({ request });
  const { supabaseUrl, supabaseAnonKey } = getPublicEnv();

  const supabase = createServerClient<Database>(
    supabaseUrl,
    supabaseAnonKey,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  const { pathname } = request.nextUrl;
  const isPublic = PUBLIC_PATHS.some((path) => pathname.startsWith(path));

  // Two ways to check the session:
  // - `getUser()` asks the Auth server and rejects a revoked/signed-out/deleted session. It is used
  //   wherever no page render follows to do that check: /login (a revoked session is served the
  //   login page instead of bouncing /dashboard <-> /login in a loop), Server Action POSTs and /api routes.
  // - `getClaims()` verifies the JWT signature and expiry locally against the cached JWKS (no Auth
  //   round trip) and refreshes an expiring session into the cookies. It is used for GET page
  //   navigations and prefetches, whose layout calls `getCurrentUser()` -> `getUser()` once, so a
  //   navigation still contacts the Auth server exactly once. A symmetric (HS256) project makes
  //   `getClaims()` fall back to `getUser()`.
  // Local failure falls through to the Auth server, so both checks agree and /login cannot bounce a valid
  // session back here in a loop. Any error (e.g. a crafted cookie) counts as signed out.
  const needsServerCheck = isPublic || request.method !== "GET" || pathname.startsWith("/api/");
  const checkLocally = async () => {
    try {
      const { data, error } = await supabase.auth.getClaims();
      logReturnedAuthError(error);
      return data?.claims?.sub ?? null;
    } catch (thrown) {
      logAuthFailure(thrown);
      return null;
    }
  };
  const askAuthServer = async () => {
    try {
      const { data, error } = await supabase.auth.getUser();
      logReturnedAuthError(error);
      return data.user?.id ?? null;
    } catch (thrown) {
      logAuthFailure(thrown);
      return null;
    }
  };
  // A bare redirect would drop the cookies the client just refreshed, leaving the browser with a rotated-away token.
  const redirectTo = (target: string) => {
    const url = new URL(target, request.nextUrl);
    const redirect = NextResponse.redirect(url);
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    return redirect;
  };
  const user = needsServerCheck ? await askAuthServer() : ((await checkLocally()) ?? (await askAuthServer()));

  // Keep the page the visitor wanted (e.g. a link in a notification e-mail) so sign-in can return to it.
  if (!user && !isPublic) {
    if (pathname.startsWith("/api/") && request.method !== "GET") {
      const unauthorized = NextResponse.json(
        { error: "Your session has expired. Sign in again and retry." },
        { status: 401, headers: { "Cache-Control": "no-store" } },
      );
      response.cookies.getAll().forEach((cookie) => unauthorized.cookies.set(cookie));
      return unauthorized;
    }
    const next = request.method === "GET" ? safeNextPath(pathname + request.nextUrl.search) : null;
    return redirectTo(next && next !== "/" ? `/login?next=${encodeURIComponent(next)}` : "/login");
  }
  if (user && isPublic) return redirectTo(safeNextPath(request.nextUrl.searchParams.get("next")) ?? "/dashboard");

  return response;
}
