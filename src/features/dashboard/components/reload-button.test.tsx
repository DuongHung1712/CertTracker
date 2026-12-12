// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReloadButton } from "./reload-button";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ReloadButton", () => {
  it("renders Reload page button and invokes window.location.reload on click", async () => {
    const user = userEvent.setup();
    const reload = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...window.location, reload },
    });

    render(<ReloadButton />);

    const button = screen.getByRole("button", { name: "Reload page" });
    expect(button.getAttribute("type")).toBe("button");

    await user.click(button);
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
