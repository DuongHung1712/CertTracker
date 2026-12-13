"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { CATALOGUE_STATUS_LABEL } from "@/components/status/labels";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useScrollableTabs } from "@/hooks/use-scrollable-tabs";

/** The number of member proposals waiting for the admin; nothing is shown at zero. */
function PendingCount({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <Badge variant="secondary" className="ml-1.5 rounded-sm px-1.5">
      {count}
      <span className="sr-only">{` ${CATALOGUE_STATUS_LABEL.pending.toLowerCase()}`}</span>
    </Badge>
  );
}

/** Catalogue tabs mirrored in `?tab=`, so refresh and shared links keep the active tab. */
export function CatalogueTabs({
  certificates,
  courses,
  certTypes,
  providers,
  pendingCertificates = 0,
  pendingCourses = 0,
}: {
  certificates: ReactNode;
  courses: ReactNode;
  /** Admin only: lookup tabs for certificate types and providers. */
  certTypes?: ReactNode;
  providers?: ReactNode;
  /** Admin only: proposals to review, so nothing is missed behind the tab that is not open. */
  pendingCertificates?: number;
  pendingCourses?: number;
}) {
  // Derived on every render: a link to `?tab=courses` (e.g. from the certificate sheet) must switch tabs too.
  const rawTab = useSearchParams().get("tab");
  const tab =
    rawTab === "courses"
      ? "courses"
      : rawTab === "types" && certTypes
        ? "types"
        : rawTab === "providers" && providers
          ? "providers"
          : "certificates";

  const {
    tabsListRef,
    canScrollLeft,
    canScrollRight,
    updateScrollState,
    scrollTabs,
    registerTab,
  } = useScrollableTabs({ activeValue: tab });

  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        // History API, not router.replace: the tab flips at once and no server round trip remounts the open sheet.
        const params = new URLSearchParams(window.location.search);
        if (value === "certificates") params.delete("tab");
        else params.set("tab", value);
        const query = params.toString();
        window.history.replaceState(null, "", query ? `${window.location.pathname}?${query}` : window.location.pathname);
      }}
    >
      <div className="relative flex items-center">
        {canScrollLeft && (
          <button
            type="button"
            aria-label="Scroll catalogue tabs left"
            onClick={() => scrollTabs("left")}
            className="absolute left-0 z-10 flex h-full cursor-pointer items-center rounded-md bg-gradient-to-r from-background via-background/95 to-transparent pr-3 pl-0.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronLeft aria-hidden className="size-4" />
          </button>
        )}
        <TabsList
          ref={tabsListRef}
          onScroll={updateScrollState}
          className="w-full flex-nowrap justify-start"
        >
          <TabsTrigger
            ref={registerTab("certificates")}
            value="certificates"
            className="shrink-0 flex-none whitespace-nowrap"
          >
            Certificates
            <PendingCount count={pendingCertificates} />
          </TabsTrigger>
          <TabsTrigger
            ref={registerTab("courses")}
            value="courses"
            className="shrink-0 flex-none whitespace-nowrap"
          >
            Courses
            <PendingCount count={pendingCourses} />
          </TabsTrigger>
          {certTypes && (
            <TabsTrigger
              ref={registerTab("types")}
              value="types"
              className="shrink-0 flex-none whitespace-nowrap"
            >
              Certificate types
            </TabsTrigger>
          )}
          {providers && (
            <TabsTrigger
              ref={registerTab("providers")}
              value="providers"
              className="shrink-0 flex-none whitespace-nowrap"
            >
              Providers
            </TabsTrigger>
          )}
        </TabsList>
        {canScrollRight && (
          <button
            type="button"
            aria-label="Scroll catalogue tabs right"
            onClick={() => scrollTabs("right")}
            className="absolute right-0 z-10 flex h-full cursor-pointer items-center rounded-md bg-gradient-to-l from-background via-background/95 to-transparent pl-3 pr-0.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronRight aria-hidden className="size-4" />
          </button>
        )}
      </div>
      <TabsContent value="certificates">{certificates}</TabsContent>
      <TabsContent value="courses">{courses}</TabsContent>
      {certTypes && <TabsContent value="types">{certTypes}</TabsContent>}
      {providers && <TabsContent value="providers">{providers}</TabsContent>}
    </Tabs>
  );
}
