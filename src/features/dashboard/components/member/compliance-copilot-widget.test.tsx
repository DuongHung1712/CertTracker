// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { ComplianceCopilotWidget } from "@/features/dashboard/components/member/compliance-copilot-widget";

afterEach(cleanup);

function hexToRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const linear = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(hexToRgb(fgHex));
  const l2 = relativeLuminance(hexToRgb(bgHex));
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

describe("ComplianceCopilotWidget", () => {
  it("is named by its visible text, uses soft-tint styling with focus ring, and opens a Coming soon panel whose question box is disabled (H7, E9)", async () => {
    render(<ComplianceCopilotWidget />);
    const toggle = screen.getByRole("button", { name: "Ask about certificates" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    const classes = toggle.className.split(/\s+/);
    expect(classes).not.toContain("bg-primary");
    expect(classes).toContain("bg-accent");
    expect(classes).toContain("text-accent-foreground");
    expect(classes).toContain("border-primary/30");
    expect(classes).toContain("focus-visible:ring-3");
    expect(classes).toContain("focus-visible:border-ring");

    await userEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const panel = screen.getByRole("region", { name: "Ask about certificates (Coming soon)" });
    expect(panel.textContent).toContain("Not available yet.");
    const box = screen.getByRole("textbox", { name: "Your question" }) as HTMLInputElement;
    expect(box.disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Send question" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("meets WCAG 1.4.3 (>= 4.5:1) contrast for bg-accent / text-accent-foreground in both light and dark themes (E10)", () => {
    const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");
    const rootBlock = /:root\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
    const darkBlock = /\.dark\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";

    const lightBg = /--accent:\s*(#[0-9A-Fa-f]{6})/.exec(rootBlock)?.[1];
    const lightFg = /--accent-foreground:\s*(#[0-9A-Fa-f]{6})/.exec(rootBlock)?.[1];
    const darkBg = /--accent:\s*(#[0-9A-Fa-f]{6})/.exec(darkBlock)?.[1];
    const darkFg = /--accent-foreground:\s*(#[0-9A-Fa-f]{6})/.exec(darkBlock)?.[1];

    expect(lightBg).toBeDefined();
    expect(lightFg).toBeDefined();
    expect(darkBg).toBeDefined();
    expect(darkFg).toBeDefined();

    expect(contrastRatio(lightFg!, lightBg!)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(darkFg!, darkBg!)).toBeGreaterThanOrEqual(4.5);
  });

  it("collapses to an icon-only circular FAB below sm while keeping aria-label (TC-08)", () => {
    render(<ComplianceCopilotWidget />);
    const toggle = screen.getByRole("button", { name: "Ask about certificates" });
    expect(toggle.getAttribute("aria-label")).toBe("Ask about certificates");
    const classes = toggle.className.split(/\s+/);
    expect(classes).toContain("size-12");
    expect(classes).toContain("rounded-full");
    expect(classes).toContain("sm:w-auto");
    const label = toggle.querySelector("span");
    expect(label?.className).toContain("hidden");
    expect(label?.className).toContain("sm:inline");
  });
});
