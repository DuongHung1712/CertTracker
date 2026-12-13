import { z } from "zod";

const publicEnvSchema = z.object({
  supabaseUrl: z.string().url(),
  supabaseAnonKey: z.string().min(1),
});

const adminEnvSchema = z.object({
  supabaseUrl: z.string().url(),
  serviceRoleKey: z.string().min(1),
});

const ENV_VAR_NAME = {
  supabaseUrl: "NEXT_PUBLIC_SUPABASE_URL",
  supabaseAnonKey: "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  serviceRoleKey: "SUPABASE_SERVICE_ROLE_KEY",
} as const;

const DEFAULT_APP_ORIGIN = "http://localhost:3000";

function formatEnvError(issues: z.core.$ZodIssue[]): Error {
  const names = [
    ...new Set(
      issues.map((issue) => {
        const key = issue.path[0];
        if (typeof key === "string" && key in ENV_VAR_NAME) {
          return ENV_VAR_NAME[key as keyof typeof ENV_VAR_NAME];
        }
        return String(key ?? "environment");
      }),
    ),
  ];
  return new Error(`Missing or invalid environment variables: ${names.join(", ")}.`);
}

export function getPublicEnv(): { supabaseUrl: string; supabaseAnonKey: string } {
  // Direct static property access is required so Next.js inlines NEXT_PUBLIC_* values into client bundles.
  const parsed = publicEnvSchema.safeParse({
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  if (!parsed.success) throw formatEnvError(parsed.error.issues);
  return parsed.data;
}

export function getSupabaseAdminEnv(): { supabaseUrl: string; serviceRoleKey: string } {
  const parsed = adminEnvSchema.safeParse({
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
  });
  if (!parsed.success) throw formatEnvError(parsed.error.issues);
  return parsed.data;
}

export function getAppOrigin(raw: string | undefined = process.env.APP_URL): URL {
  if (!raw) return new URL(DEFAULT_APP_ORIGIN);
  try {
    const parsed = new URL(raw.trim());
    const hasCredentials = Boolean(parsed.username || parsed.password);
    const isHttps = parsed.protocol === "https:";
    const isLocalHttp =
      parsed.protocol === "http:" && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
    if (!hasCredentials && (isHttps || isLocalHttp)) {
      return new URL(parsed.origin);
    }
  } catch {
    // Fall back to the local default origin when APP_URL is malformed.
  }
  return new URL(DEFAULT_APP_ORIGIN);
}
