// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ToursSeenProvider, useTourSeen } from "@/features/tour/components/tours-seen";

describe("useTourSeen", () => {
  it("reads the seen list from the provider", () => {
    const { result } = renderHook(() => [useTourSeen("dashboard"), useTourSeen("add-certificate")], {
      wrapper: ({ children }) => <ToursSeenProvider seen={["dashboard"]}>{children}</ToursSeenProvider>,
    });
    expect(result.current).toEqual([true, false]);
  });

  it("counts every tour as seen without a provider so nothing auto-starts", () => {
    const { result } = renderHook(() => useTourSeen("add-certificate"));
    expect(result.current).toBe(true);
  });
});
