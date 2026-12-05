"use client";

import * as React from "react";

interface UseScrollableTabsOptions {
  activeValue: string;
  enabled?: boolean;
  scrollStep?: number;
}

export function useScrollableTabs({
  activeValue,
  enabled = true,
  scrollStep = 260,
}: UseScrollableTabsOptions) {
  const [tabsListEl, setTabsListEl] = React.useState<HTMLDivElement | null>(null);
  const tabRefs = React.useRef<Map<string, HTMLElement>>(new Map());
  const prevActiveRef = React.useRef(activeValue);
  const [canScrollLeft, setCanScrollLeft] = React.useState(false);
  const [canScrollRight, setCanScrollRight] = React.useState(false);

  const updateScrollState = React.useCallback(() => {
    if (!tabsListEl) return;
    setCanScrollLeft(tabsListEl.scrollLeft > 2);
    setCanScrollRight(tabsListEl.scrollLeft + tabsListEl.clientWidth < tabsListEl.scrollWidth - 2);
  }, [tabsListEl]);

  React.useEffect(() => {
    if (!enabled || !tabsListEl) return;
    const raf = requestAnimationFrame(updateScrollState);

    const handleWheel = (e: WheelEvent) => {
      if (tabsListEl.scrollWidth <= tabsListEl.clientWidth) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        tabsListEl.scrollLeft += e.deltaY;
        updateScrollState();
      }
    };
    tabsListEl.addEventListener("wheel", handleWheel, { passive: false });

    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target;
      if (target instanceof HTMLElement && target.getAttribute("role") === "tab") {
        target.scrollIntoView?.({
          behavior: "smooth",
          block: "nearest",
          inline: "nearest",
        });
      }
    };
    tabsListEl.addEventListener("focusin", handleFocusIn);

    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(updateScrollState) : null;
    observer?.observe(tabsListEl);
    // Tabs added or removed change scrollWidth without resizing the list box, which the ResizeObserver misses.
    const mutations = typeof MutationObserver !== "undefined" ? new MutationObserver(updateScrollState) : null;
    mutations?.observe(tabsListEl, { childList: true, subtree: true, characterData: true });

    return () => {
      cancelAnimationFrame(raf);
      tabsListEl.removeEventListener("wheel", handleWheel);
      tabsListEl.removeEventListener("focusin", handleFocusIn);
      observer?.disconnect();
      mutations?.disconnect();
    };
  }, [enabled, tabsListEl, updateScrollState]);

  React.useEffect(() => {
    const changed = prevActiveRef.current !== activeValue;
    prevActiveRef.current = activeValue;
    if (!enabled || !changed) return;

    const activeTabEl =
      tabRefs.current.get(activeValue) ??
      tabsListEl?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]') ??
      null;
    activeTabEl?.scrollIntoView?.({
      behavior: "smooth",
      block: "nearest",
      inline: "nearest",
    });
  }, [activeValue, enabled, tabsListEl]);

  const scrollTabs = React.useCallback(
    (direction: "left" | "right") => {
      if (!tabsListEl) return;
      tabsListEl.scrollBy({ left: direction === "left" ? -scrollStep : scrollStep, behavior: "smooth" });
    },
    [scrollStep, tabsListEl],
  );

  const registerTab = React.useCallback(
    (value: string) => (el: HTMLElement | null) => {
      if (el) {
        tabRefs.current.set(value, el);
      } else {
        tabRefs.current.delete(value);
      }
    },
    [],
  );

  return {
    tabsListRef: setTabsListEl,
    canScrollLeft,
    canScrollRight,
    updateScrollState,
    scrollTabs,
    registerTab,
  };
}
