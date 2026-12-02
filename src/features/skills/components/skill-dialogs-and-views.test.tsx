// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Skill } from "../types";
import { SkillAssessmentDialog } from "./skill-assessment-dialog";
import { SkillCard } from "./skill-card";
import { SkillDetailDialog } from "./skill-detail-dialog";
import { SkillTable } from "./skill-table";

const BASE_SKILL: Skill = {
  id: "5eed0000-0000-0000-0000-00000000a201",
  code: "SKL-CLD-01",
  name: "Cloud Architecture & AWS Services",
  category: "cloud",
  description: "Designing AWS VPCs, IAM boundaries, and serverless workloads.",
  currentLevel: 3,
  verification: "self_assessed",
  yearsOfExperience: 2.5,
  lastEvaluatedAt: "2026-10-15",
  isSaved: true,
};

describe("Skills UI component polish (P2–P3)", () => {
  afterEach(cleanup);

  it("renders compact Exp. column in SkillTable (value or em-dash)", () => {
    const zeroExpSkill: Skill = { ...BASE_SKILL, id: "skill-2", name: "Docker", yearsOfExperience: 0 };
    render(
      <SkillTable
        skills={[BASE_SKILL, zeroExpSkill]}
        onViewDetails={vi.fn()}
        onAssess={vi.fn()}
        onQuickRate={vi.fn()}
      />,
    );

    expect(screen.getByRole("columnheader", { name: "Exp." })).toBeDefined();
    expect(screen.getByText("2.5y")).toBeDefined();
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(1);
  });

  it("includes SkillLegendPopover in SkillCard", async () => {
    const user = userEvent.setup();
    render(
      <SkillCard
        skill={BASE_SKILL}
        onViewDetails={vi.fn()}
        onAssess={vi.fn()}
        onQuickRate={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("button", { name: "What the levels 0–5 mean" }));
    expect(screen.getByText("Skill levels")).toBeDefined();
  });

  it("shows Level 0 Self-rated note in SkillDetailDialog when a linked certificate exists", () => {
    const levelZeroWithCert: Skill = {
      ...BASE_SKILL,
      currentLevel: 0,
      verification: "self_assessed",
      certifiedProof: {
        certificateName: "AWS Certified Cloud Practitioner",
        certificateCode: "CLF-C02",
        issuer: "AWS",
        verifiedDate: "2026-01-10",
      },
    };

    render(
      <SkillDetailDialog
        skill={levelZeroWithCert}
        onOpenChange={vi.fn()}
        onOpenAssess={vi.fn()}
      />,
    );

    expect(screen.getByText(/Level 0 remains Self-rated until rated Level 1\+/i)).toBeDefined();
  });

  it("supports roving tabIndex and ArrowLeft/ArrowRight/Home/End in SkillAssessmentDialog", async () => {
    const user = userEvent.setup();
    render(
      <SkillAssessmentDialog
        skill={BASE_SKILL}
        onOpenChange={vi.fn()}
        onSave={vi.fn()}
      />,
    );

    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(6);
    expect(radios[3].getAttribute("tabindex")).toBe("0");
    expect(radios[0].getAttribute("tabindex")).toBe("-1");

    radios[3].focus();
    await user.keyboard("{ArrowRight}");
    expect(radios[4].getAttribute("aria-checked")).toBe("true");
    expect(radios[4].getAttribute("tabindex")).toBe("0");

    await user.keyboard("{Home}");
    expect(radios[0].getAttribute("aria-checked")).toBe("true");

    await user.keyboard("{End}");
    expect(radios[5].getAttribute("aria-checked")).toBe("true");

    await user.keyboard("{ArrowLeft}");
    expect(radios[4].getAttribute("aria-checked")).toBe("true");
  });
});
