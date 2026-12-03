import { describe, expect, it } from "vitest";
import type { Role } from "@/components/status/labels";
import { addCertificateTourSteps, dashboardTourSteps, myLearningTourSteps } from "@/features/tour/steps";

describe("dashboardTourSteps", () => {
  it("returns personal and catalogue steps for a linked member", () => {
    const steps = dashboardTourSteps("member", true);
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
    const steps = dashboardTourSteps("admin", false);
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
    const steps = dashboardTourSteps("manager", true);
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
    const steps = dashboardTourSteps(role, hasMember);
    expect(steps[0]?.selector).toBe("#main-content");
    expect(steps.at(-1)?.selector).toBe('[data-tour="user-menu"]');
    expect(steps.length).toBeLessThanOrEqual(8);
  });
});

describe("myLearningTourSteps", () => {
  it("returns 4 steps without the AI step when aiReaderEnabled is false", () => {
    const steps = myLearningTourSteps(false);

    expect(steps.map((step) => step.selector)).toEqual([
      '[data-tour="tab-certificates"]',
      '[data-tour="add-certificate"]',
      '[data-tour="tab-learning"]',
      '[data-tour="my-learning-tour"]',
    ]);
    for (const step of steps) {
      expect(step.title).not.toContain("AI");
      expect(step.description).not.toContain("AI");
    }
  });

  it("returns 5 steps with the AI step third when aiReaderEnabled is true", () => {
    const steps = myLearningTourSteps(true);

    expect(steps.map((step) => step.selector)).toEqual([
      '[data-tour="tab-certificates"]',
      '[data-tour="add-certificate"]',
      '[data-tour="add-certificate"]',
      '[data-tour="tab-learning"]',
      '[data-tour="my-learning-tour"]',
    ]);
    expect(steps[2]?.title).toBe("Or let AI fill it");
  });

  it("says where Add certificate is, so the step reads right when it shows centred on the Learning tab", () => {
    const add = myLearningTourSteps(false)[1];
    expect(add?.description).toMatch(/^On the Certificates tab, press Add certificate/);
  });

  it("keeps the Learning tab step short and only names what that tab shows", () => {
    const learning = myLearningTourSteps(false)[2];
    expect(learning?.title).toBe("Your courses and exams");
    expect(learning?.description).not.toContain("Add learning");
  });
});

describe("addCertificateTourSteps", () => {
  it("walks the hand-filled form when the AI reader is off", () => {
    const steps = addCertificateTourSteps(false, "propose");
    expect(steps.map((step) => step.selector)).toEqual([
      '[data-tour="record-kind"]',
      '[data-tour="record-certificate"]',
      '[data-tour="record-issued"]',
      '[data-tour="record-url"]',
      '[data-tour="record-evidence"]',
      '[data-tour="record-save"]',
    ]);
  });

  it("starts with the AI card and drops the evidence step when the AI reader is on", () => {
    // The AI card is the evidence upload in Add mode; the plain dropzone is not rendered.
    const steps = addCertificateTourSteps(true, "propose");
    expect(steps.map((step) => step.selector)).toEqual([
      '[data-tour="record-ai"]',
      '[data-tour="record-kind"]',
      '[data-tour="record-certificate"]',
      '[data-tour="record-issued"]',
      '[data-tour="record-url"]',
      '[data-tour="record-save"]',
    ]);
    expect(steps[0].description).toMatch(/check every field/i);
  });

  it.each([
    ["catalogue", /add it in the catalogue/i],
    ["propose", /propose a new one/i],
    ["ask", /ask an admin/i],
  ] as const)("tells a %s user what to do when the certificate is missing", (missing, text) => {
    const picker = addCertificateTourSteps(false, missing).find(
      (step) => step.selector === '[data-tour="record-certificate"]',
    );
    expect(picker?.description).toMatch(text);
  });
});
