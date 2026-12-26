import { z } from "zod";
import { getCurrentUser } from "@/features/auth/queries";
import { createClient } from "@/lib/supabase/server";

/**
 * BFF hop to the Rust API (decision #83). Off unless BACKEND_URL is set: returns `null` and the
 * caller keeps serving the route itself. Rust reads its own Postgres, so turn it on only once the
 * data lives there (spec: phase 5).
 *
 * `user`: the authoritative `getUser()` runs here first, because Rust verifies the JWT locally and
 * cannot see a revoked session (decision #57 gap). `passthrough` (cron): the caller's own
 * Authorization header goes through; Rust checks CRON_SECRET.
 */
export type ForwardOptions = { auth?: "user" | "passthrough" };

const backendUrlSchema = z.url({ protocol: /^https?$/ });
const PASSED_BACK = ["content-type", "content-disposition", "cache-control", "location"];
const TIMEOUT_MS = 55_000; // under the routes' maxDuration of 60 s
const errorEnvelopeSchema = z.object({ error: z.object({ message: z.string() }) });

const fail = (error: string, status: number) => Response.json({ error }, { status });

export async function forwardToBackend(request: Request, options: ForwardOptions = {}): Promise<Response | null> {
  const raw = process.env.BACKEND_URL?.trim();
  if (!raw) return null;
  const base = backendUrlSchema.safeParse(raw);
  if (!base.success) {
    console.error("backend: BACKEND_URL must be an http(s) URL");
    return fail("Something went wrong. Try again.", 500);
  }

  const headers = new Headers();
  const contentType = request.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);
  if (options.auth === "passthrough") {
    const authorization = request.headers.get("authorization");
    if (authorization) headers.set("authorization", authorization);
  } else {
    if (!(await getCurrentUser())) return fail("Not signed in.", 401);
    const {
      data: { session },
    } = await (await createClient()).auth.getSession();
    if (!session) return fail("Not signed in.", 401);
    headers.set("authorization", `Bearer ${session.access_token}`);
  }

  const source = new URL(request.url);
  const target = new URL(source.pathname + source.search, base.data);
  const hasBody = request.method !== "GET" && request.method !== "HEAD";

  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: request.method,
      headers,
      body: hasBody ? request.body : undefined,
      // Streams the upload instead of buffering it here (Node fetch requires this for a stream body).
      duplex: hasBody ? "half" : undefined,
      redirect: "manual", // evidence answers 307 to a signed URL; the browser follows it
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    } as RequestInit);
  } catch (error) {
    console.error("backend: request failed", error);
    return fail("The service is unavailable. Try again.", 502);
  }

  const responseHeaders = new Headers();
  for (const name of PASSED_BACK) {
    const value = upstream.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  if (upstream.ok || upstream.status === 307) {
    return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
  }
  // Errors are small: read once, and reshape Rust's envelope into the { error } the UI reads.
  const text = await upstream.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    // not JSON: pass the text through below
  }
  const parsed = errorEnvelopeSchema.safeParse(json);
  if (parsed.success) return fail(parsed.data.error.message, upstream.status);
  return new Response(text, { status: upstream.status, headers: responseHeaders });
}
