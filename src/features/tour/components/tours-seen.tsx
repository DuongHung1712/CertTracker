"use client";

import { createContext, useContext } from "react";
import type { TourId } from "@/features/tour/schema";

// No provider (tests, pages outside the app shell) counts as seen: nothing auto-starts there.
const ToursSeenContext = createContext<readonly string[] | null>(null);

/** Hands the signed-in user's `profiles.tours_seen` to tours inside client components (e.g. a form sheet). */
export function ToursSeenProvider({ seen, children }: { seen: readonly string[]; children: React.ReactNode }) {
  return <ToursSeenContext.Provider value={seen}>{children}</ToursSeenContext.Provider>;
}

export function useTourSeen(tour: TourId): boolean {
  const seen = useContext(ToursSeenContext);
  return seen === null || seen.includes(tour);
}
