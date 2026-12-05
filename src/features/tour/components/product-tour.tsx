"use client";

import "driver.js/dist/driver.css";
import { driver, type Driver, type DriveStep } from "driver.js";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { completeTour } from "@/features/tour/actions";
import type { TourId } from "@/features/tour/schema";
import type { TourStep } from "@/features/tour/steps";

function isElementVisible(el: Element): boolean {
  return el.getClientRects().length > 0;
}

function buildDriverSteps(steps: TourStep[]): DriveStep[] {
  return steps.map((step) => {
    const popover = {
      title: step.title,
      description: step.description,
    };

    if (!step.selector) {
      return { popover };
    }

    const el = document.querySelector(step.selector);

    if (el && isElementVisible(el)) {
      return {
        element: step.selector,
        popover,
      };
    }

    // Missing or hidden targets (e.g. closed mobile sidebar or inactive tab) render centred.
    return { popover };
  });
}

/**
 * Guided product tour. Auto-starts when `autoStart` is true (first visit or
 * `?tour=1`), marks `tour` seen when closed, and strips `?tour=1` from the URL.
 */
export function ProductTour({
  tour,
  steps,
  autoStart,
  keyboard = true,
  startDelayMs = 0,
  onClose,
}: {
  tour: TourId;
  steps: TourStep[];
  autoStart: boolean;
  /** Arrow keys and Esc; off inside a sheet, where Esc would close the sheet too. */
  keyboard?: boolean;
  /** Wait for an opening sheet to finish sliding in before measuring targets. */
  startDelayMs?: number;
  /** Called when the user ends the tour (Done, Skip, close), not when the host unmounts. */
  onClose?: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const startedRef = useRef(false);
  const driverRef = useRef<Driver | null>(null);
  const unmountTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unmountingRef = useRef(false);
  const startTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  const hasTourParam = searchParams.get("tour") === "1";
  // Closing a replay drops only `tour`; the rest (e.g. ?tab=learning) stays.
  const restQuery = (() => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("tour");
    return params.toString();
  })();

  useEffect(() => {
    if (unmountTimerRef.current !== null) {
      clearTimeout(unmountTimerRef.current);
      unmountTimerRef.current = null;
    }
    unmountingRef.current = false;

    // Every run returns this cleanup: a re-render with new props (realtime refresh) must not leave
    // the running tour without one, or leaving the page would keep its overlay on screen.
    // Destroy is deferred so React StrictMode's synchronous remount cancels it without
    // killing the tour or marking it seen.
    const scheduleDestroy = () => {
      unmountTimerRef.current = setTimeout(() => {
        unmountingRef.current = true;
        if (startTimerRef.current !== null) {
          clearTimeout(startTimerRef.current);
          startTimerRef.current = null;
        }
        driverRef.current?.destroy();
        driverRef.current = null;
        startedRef.current = false;
      }, 0);
    };

    if (!autoStart) {
      startedRef.current = false;
      return scheduleDestroy;
    }

    if (startedRef.current) {
      return scheduleDestroy;
    }
    startedRef.current = true;

    const prefersReducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const start = () => {
      startTimerRef.current = null;
      const driverObj = driver({
        steps: buildDriverSteps(steps),
        showProgress: true,
        animate: !prefersReducedMotion,
        // A click on a highlighted nav link would leave the page and end the tour unsaved.
        disableActiveInteraction: true,
        // Require explicit Skip tour / close button so accidental outside clicks do not end the tour.
        overlayClickBehavior: "none",
        allowKeyboardControl: keyboard,
        nextBtnText: "Next",
        prevBtnText: "Back",
        doneBtnText: "Done",
        onPopoverRender: (popover, { driver: instance }) => {
          popover.title.setAttribute("aria-live", "polite");
          // The last step already ends with Done; a Skip beside it would be a second way to say the same.
          if (!instance.isLastStep() && !popover.footerButtons.querySelector(".driver-popover-skip-btn")) {
            const skipBtn = document.createElement("button");
            skipBtn.type = "button";
            skipBtn.className = "driver-popover-footer-btn driver-popover-skip-btn";
            skipBtn.textContent = "Skip tour";
            skipBtn.addEventListener("click", () => {
              instance.destroy();
            });
            popover.footerButtons.prepend(skipBtn);
          }
        },
        onDestroyed: () => {
          driverRef.current = null;
          startedRef.current = false;
          if (unmountingRef.current) return;

          void completeTour(tour);
          onCloseRef.current?.();
          if (hasTourParam) {
            router.replace(restQuery ? `${pathname}?${restQuery}` : pathname, { scroll: false });
          }
        },
      });

      driverRef.current = driverObj;
      driverObj.drive();
    };

    if (startDelayMs > 0) {
      startTimerRef.current = setTimeout(start, startDelayMs);
    } else {
      start();
    }

    return scheduleDestroy;
  }, [autoStart, tour, steps, hasTourParam, restQuery, pathname, router, keyboard, startDelayMs]);

  return null;
}
