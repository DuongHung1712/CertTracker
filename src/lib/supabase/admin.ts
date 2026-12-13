import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseAdminEnv } from "@/lib/env";
import type { Database } from "@/types/database";

/**
 * Service-role client: bypasses RLS. ONLY the cron route handlers may import this file (ESLint enforces it;
 * decisions #35). Never reachable from the browser: `server-only` fails the build if a client component pulls it in.
 */
export function createAdminClient() {
  const { supabaseUrl, serviceRoleKey } = getSupabaseAdminEnv();
  return createClient<Database>(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
}
