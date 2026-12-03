"use server";

import { revalidatePath } from "next/cache";
import { err, ok, type Result } from "@/lib/result";
import { createClient } from "@/lib/supabase/server";

/**
 * Marks the signed-in user's onboarding tour as completed via the
 * `complete_onboarding` SECURITY DEFINER RPC (idempotent; preserves the first timestamp).
 */
export async function completeOnboarding(): Promise<Result<null>> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("complete_onboarding");
  if (error) {
    return err("Could not save the tour status.");
  }
  // The cached dashboard still has autoStart=true; drop it so Back does not replay the tour.
  revalidatePath("/dashboard");
  return ok(null);
}
