"use client";

import "driver.js/dist/driver.css";
import { driver, type Driver, type DriveStep } from "driver.js";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import type { Role } from "@/components/status/labels";
import { completeOnboarding } from "@/features/tour/actions";
import { tourSteps } from "@/features/tour/steps";

function isElementVisible(el: Element): boolean {
  return el.getClientRects().length > 0;
}

function buildDriverSteps(role: Role, hasMember: boolean): DriveStep[] {
  return tourSteps(role, hasMember).map((step) => {
    const el = document.querySelector(step.selector);
    const popover = {
      title: step.title,
      description: step.description,
    };

    if (el && isElementVisible(el)) {
      return {
        element: step.selector,
        popover,
      };
    }

    // Missing or hidden targets (e.g. closed mobile sidebar) render centred.
    return { popover };
  });
}

/**
 * Guided product tour on `/dashboard`. Auto-starts on first sign-in or when
 * `?tour=1` is present, and marks onboarding completed when closed.
 */
export function ProductTour({
  role,
  hasMember,
  autoStart,
}: {
  role: Role;
  hasMember: boolean;
  autoStart: boolean;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const startedRef = useRef(false);
  const driverRef = useRef<Driver | null>(null);
  const unmountTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unmountingRef = useRef(false);

  const hasTourParam = searchParams.get("tour") === "1";

  useEffect(() => {
    if (unmountTimerRef.current !== null) {
      clearTimeout(unmountTimerRef.current);
      unmountTimerRef.current = null;
    }
    unmountingRef.current = false;

    if (!autoStart) {
      startedRef.current = false;
      return;
    }

    if (startedRef.current) {
      return;
    }
    startedRef.current = true;

    const prefersReducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const driverObj = driver({
      steps: buildDriverSteps(role, hasMember),
      showProgress: true,
      animate: !prefersReducedMotion,
      // A click on a highlighted nav link would leave the page and end the tour unsaved.
      disableActiveInteraction: true,
      nextBtnText: "Next",
      prevBtnText: "Back",
      doneBtnText: "Done",
      onPopoverRender: (popover, { driver: instance }) => {
        popover.title.setAttribute("aria-live", "polite");
        if (!popover.footerButtons.querySelector(".driver-popover-skip-btn")) {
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

        void completeOnboarding();
        if (hasTourParam) {
          router.replace("/dashboard", { scroll: false });
        }
      },
    });

    driverRef.current = driverObj;
    driverObj.drive();

    return () => {
      // Defer destroy so React StrictMode's synchronous remount cancels it
      // without killing the tour or prematurely marking onboarding complete.
      unmountTimerRef.current = setTimeout(() => {
        unmountingRef.current = true;
        driverRef.current?.destroy();
        driverRef.current = null;
        startedRef.current = false;
      }, 0);
    };
  }, [autoStart, role, hasMember, hasTourParam, router]);

  return null;
}
