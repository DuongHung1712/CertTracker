// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import NotFound from "./not-found";

afterEach(cleanup);

describe("NotFound (BUG-02)", () => {
  it("renders 'Page not found' heading and 'Back to Dashboard' link to /dashboard", () => {
    const { container } = render(<NotFound />);

    expect(screen.getByRole("heading", { name: "Page not found" })).toBeDefined();
    const link = screen.getByRole("link", { name: "Back to Dashboard" });
    expect(link.getAttribute("href")).toBe("/dashboard");

    // Uses design-system tokens, no hardcoded hex colors
    expect(container.innerHTML).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
  });
});
