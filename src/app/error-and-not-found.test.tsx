// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import AppError from "@/app/(app)/error";
import AppNotFound from "@/app/(app)/not-found";
import RootError from "@/app/error";
import GlobalError from "@/app/global-error";
import RootNotFound from "@/app/not-found";

let consoleError: MockInstance<typeof console.error>;

beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  consoleError.mockRestore();
});

describe("not-found boundaries", () => {
  it.each([
    ["RootNotFound", RootNotFound, true],
    ["AppNotFound", AppNotFound, false],
  ])("%s renders a Page not found heading, dashboard link, and expected main landmark", (_name, Component, expectsMain) => {
    const { container } = render(<Component />);

    expect(screen.getByRole("heading", { level: 1, name: "Page not found" })).toBeDefined();
    const link = screen.getByRole("link", { name: /^(Go to dashboard|Back to Dashboard)$/i });
    expect(link.getAttribute("href")).toBe("/dashboard");
    expect(Boolean(container.querySelector("main"))).toBe(expectsMain);
  });
});

describe("error boundaries", () => {
  it.each([
    ["RootError", RootError, true],
    ["AppError", AppError, false],
  ])("%s invokes reset on Try again, links to /dashboard, hides error.message, and respects main landmark", async (_name, Component, expectsMain) => {
    const user = userEvent.setup();
    const reset = vi.fn();
    const error = Object.assign(new Error("secret db failure"), { digest: "dig-123" });

    const { container } = render(<Component error={error} reset={reset} />);

    expect(screen.getByRole("heading", { level: 1, name: "Something went wrong" })).toBeDefined();
    expect(screen.getByRole("link", { name: /^(Go to dashboard|Back to Dashboard)$/i }).getAttribute("href")).toBe("/dashboard");
    expect(document.body.textContent).not.toContain("secret db failure");
    expect(Boolean(container.querySelector("main"))).toBe(expectsMain);

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(reset).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledWith("[error-boundary]", "Error", "dig-123");
  });

  it("GlobalError renders fallback heading, calls reset on Try again, and hides error.message", async () => {
    const user = userEvent.setup();
    const reset = vi.fn();
    const error = Object.assign(new Error("secret db failure"), { digest: "dig-999" });

    render(<GlobalError error={error} reset={reset} />);

    expect(screen.getByRole("heading", { level: 1, name: "Something went wrong" })).toBeDefined();
    expect(document.body.textContent).not.toContain("secret db failure");
    expect(document.title).toBe("Something went wrong | CertTracker");

    const retryButton = screen.getByRole("button", { name: "Try again" });
    expect(retryButton.getAttribute("type")).toBe("button");
    expect(retryButton.className).toContain("focus-visible:outline-ring");

    await user.click(retryButton);
    expect(reset).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledWith("[global-error-boundary]", "Error", "dig-999");
  });

  it.each([
    ["RootError", RootError, "[error-boundary]"],
    ["AppError", AppError, "[error-boundary]"],
    ["GlobalError", GlobalError, "[global-error-boundary]"],
  ])("%s logs no-digest when error.digest is omitted and never exposes error.message", (_name, Component, prefix) => {
    const error = new Error("sensitive stack token=abc");
    render(<Component error={error} reset={vi.fn()} />);

    expect(document.body.textContent).not.toContain("sensitive stack token=abc");
    expect(consoleError).toHaveBeenCalledWith(prefix, "Error", "no-digest");
  });
});
