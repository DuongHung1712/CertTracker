// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Explorer } from "@/features/dashboard/components/explorer";
import type { TabConfig } from "@/features/dashboard/components/explorer/types";

afterEach(cleanup);

const TABS: TabConfig[] = [
  {
    id: "team",
    label: "By team",
    groupLabel: "Team",
    result: {
      ok: true,
      data: [
        {
          key: "t1",
          label: "Team Cloud",
          headcount: 4,
          people: 3,
          records: 5,
          done: 3,
          inProgress: 1,
          notStarted: 1,
          valid: 2,
          expired: 1,
        },
      ],
    },
  },
  {
    id: "provider",
    label: "By provider",
    groupLabel: "Provider",
    result: { ok: true, data: [] },
  },
];

describe("Explorer tab strip (P1-13)", () => {
  it("uses group/tab, WCAG-compliant min-h-8 targets, high-contrast active count chips, and no stale data-[state=active] selector", () => {
    render(<Explorer tabs={TABS} defaultTab="team" />);

    const teamTab = screen.getByRole("tab", { name: /By team/ });
    const providerTab = screen.getByRole("tab", { name: /By provider/ });

    for (const tab of [teamTab, providerTab]) {
      expect(tab.className).toContain("group/tab");
      expect(tab.className).toContain("min-h-8");
      expect(tab.className).not.toContain("h-7");
      expect(tab.className).not.toContain("data-[state=active]");

      const chip = tab.querySelector("span.tabular-nums");
      expect(chip).not.toBeNull();
      expect(chip?.className).toContain("group-data-active/tab:bg-primary-foreground/20");
      expect(chip?.className).toContain("group-data-active/tab:text-primary-foreground");
      expect(chip?.className).not.toContain("transition-all");
    }
  });
});
