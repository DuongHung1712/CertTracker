import { describe, expect, it } from "vitest";
import type { Role } from "@/components/status/labels";
import { tourSteps } from "@/features/tour/steps";

describe("tourSteps", () => {
  it("returns personal and catalogue steps for a linked member", () => {
    const steps = tourSteps("member", true);
    expect(steps.map((step) => step.selector)).toEqual([
      "#main-content",
      '[data-tour="nav-/me"]',
      '[data-tour="nav-/skills"]',
      '[data-tour="nav-/goals"]',
      '[data-tour="nav-/courses"]',
      '[data-tour="user-menu"]',
    ]);
  });

  it("omits member-only steps and uses Skill reviews for an unlinked admin", () => {
    const steps = tourSteps("admin", false);
    const selectors = steps.map((step) => step.selector);

    expect(selectors).not.toContain('[data-tour="nav-/me"]');
    expect(selectors).not.toContain('[data-tour="nav-/goals"]');
    expect(selectors).toContain('[data-tour="nav-/members"]');
    expect(selectors).toContain('[data-tour="nav-/records"]');

    const skillsStep = steps.find((step) => step.selector === '[data-tour="nav-/skills"]');
    expect(skillsStep?.title).toBe("Skill reviews");
    expect(skillsStep?.description).toContain("Review Level 5");
  });

  it("uses My skills with manager review context and includes team steps for a linked manager", () => {
    const steps = tourSteps("manager", true);
    const selectors = steps.map((step) => step.selector);

    expect(selectors).toContain('[data-tour="nav-/members"]');
    expect(selectors).toContain('[data-tour="nav-/records"]');

    const skillsStep = steps.find((step) => step.selector === '[data-tour="nav-/skills"]');
    expect(skillsStep?.title).toBe("My skills");
    expect(skillsStep?.description).toContain("Managers also review Level 5 requests here.");
  });

  it.each<[Role, boolean]>([
    ["member", true],
    ["member", false],
    ["manager", true],
    ["manager", false],
    ["admin", true],
    ["admin", false],
  ])("always starts at #main-content, ends at user-menu, and has <= 8 steps (%s, hasMember=%s)", (role, hasMember) => {
    const steps = tourSteps(role, hasMember);
    expect(steps[0]?.selector).toBe("#main-content");
    expect(steps.at(-1)?.selector).toBe('[data-tour="user-menu"]');
    expect(steps.length).toBeLessThanOrEqual(8);
  });
});
