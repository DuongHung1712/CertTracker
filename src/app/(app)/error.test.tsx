// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import AppError from "./error";

afterEach(cleanup);

describe("AppError boundary (TC-31)", () => {
  it("shows a generic heading, calls reset once on Try again, hides raw error.message, and links to /dashboard", async () => {
    const reset = vi.fn();
    const error = Object.assign(new Error("SECRET_DB_STACK_TRACE"), { digest: "err-digest-42" });

    render(<AppError error={error} reset={reset} />);

    expect(screen.getByText("Something went wrong")).toBeTruthy();
    expect(screen.queryByText(/SECRET_DB_STACK_TRACE/)).toBeNull();
    expect(screen.getByText(/err-digest-42/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to Dashboard" }).getAttribute("href")).toBe("/dashboard");

    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it("omits digest reference when error.digest is absent", () => {
    const reset = vi.fn();
    render(<AppError error={new Error("INTERNAL_LEAK")} reset={reset} />);

    expect(screen.getByText("Something went wrong")).toBeTruthy();
    expect(screen.queryByText(/INTERNAL_LEAK/)).toBeNull();
    expect(screen.queryByText(/Reference:/)).toBeNull();
  });
});
