"use client";

import { useState } from "react";
import { CircleHelp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ProductTour } from "@/features/tour/components/product-tour";
import { useTourSeen } from "@/features/tour/components/tours-seen";
import type { TourId } from "@/features/tour/schema";
import type { TourStep } from "@/features/tour/steps";

/**
 * Tour state for a form sheet: runs on the first open while `active` (Add, not Edit)
 * and again after `replay()`. A replay ends with the tour or with the sheet.
 */
export function useFormTour(tour: TourId, active: boolean) {
  const seen = useTourSeen(tour);
  const [replaying, setReplaying] = useState(false);
  if (!active && replaying) setReplaying(false);
  return {
    running: active && (!seen || replaying),
    replay: () => setReplaying(true),
    end: () => setReplaying(false),
  };
}

/** The (?) next to a sheet title that replays its tour. */
export function FormTourButton({ onClick }: { onClick: () => void }) {
  return (
    <Button type="button" variant="ghost" size="icon-sm" aria-label="How to fill this form" title="How to fill this form" onClick={onClick}>
      <CircleHelp aria-hidden="true" />
    </Button>
  );
}

/** The tour itself, tuned for a sheet: no keys (Esc would close the sheet) and a wait for the slide-in. */
export function FormTour({ tour, steps, onClose }: { tour: TourId; steps: TourStep[]; onClose: () => void }) {
  return <ProductTour tour={tour} steps={steps} autoStart keyboard={false} startDelayMs={350} onClose={onClose} />;
}
