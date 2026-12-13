"use server";

import { revalidatePath } from "next/cache";
import { tourIdSchema } from "@/features/tour/schema";
import { err, ok, type Result } from "@/lib/result";
import { createClient } from "@/lib/supabase/server";

/**
 * Marks a product tour as seen for the signed-in user via the `mark_tour_seen`
 * SECURITY DEFINER RPC (idempotent).
 */
export async function completeTour(tour: unknown): Promise<Result<null>> {
  const parsed = tourIdSchema.safeParse(tour);
  if (!parsed.success) {
    return err("Unknown tour.");
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_tour_seen", { p_tour: parsed.data });
  if (error) {
    return err("Could not save the tour status.");
  }

  // The (app) layout hands the seen list to every page and form; cached copies would replay the tour.
  revalidatePath("/", "layout");
  return ok(null);
}
