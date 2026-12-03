import { z } from "zod";

// Keep in sync with the list in public.mark_tour_seen (migration 20261203000001).
export const tourIdSchema = z.enum(["dashboard", "my-learning", "add-certificate", "add-learning", "my-skills"]);

export type TourId = z.infer<typeof tourIdSchema>;
