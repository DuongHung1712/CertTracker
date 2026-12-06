// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useScrollableTabs } from "@/hooks/use-scrollable-tabs";

function Harness({ count }: { count: number }) {
  const { tabsListRef, canScrollRight } = useScrollableTabs({ activeValue: "a" });
  return (
    <>
      <div ref={tabsListRef} data-testid="list">
        {Array.from({ length: count }, (_, i) => (
          <span key={i}>tab {i}</span>
        ))}
      </div>
      <output>{canScrollRight ? "right" : "none"}</output>
    </>
  );
}

afterEach(cleanup);

describe("useScrollableTabs", () => {
  it("shows the right arrow once added tabs overflow, without a resize", async () => {
    const { rerender } = render(<Harness count={1} />);
    const list = screen.getByTestId("list");
    Object.defineProperty(list, "clientWidth", { configurable: true, value: 100 });
    // jsdom has no layout: overflow follows the number of tabs.
    Object.defineProperty(list, "scrollWidth", { configurable: true, get: () => list.children.length * 60 });

    await act(async () => rerender(<Harness count={4} />));

    expect(screen.getByRole("status").textContent).toBe("right");
  });
});
