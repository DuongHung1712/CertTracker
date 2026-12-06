// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
    expect(screen.getByRole("columnheader", { name: "Evidence" })).toBeDefined();
    expect(screen.getByText("2.5y")).toBeDefined();
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(1);
  });

  it("renders + Add evidence CTA for rated skills without evidence and hides it for level 0 or read-only views", async () => {
    const user = userEvent.setup();
    const onAssess = vi.fn();
    const level4NoProof: Skill = { ...BASE_SKILL, id: "s-l4", name: "Terraform", currentLevel: 4 };
    const pendingNoProof: Skill = {
      ...BASE_SKILL,
      id: "s-pending",
      name: "Kubernetes",
      currentLevel: 5,
      verification: "pending_review",
    };
    const level0NoProof: Skill = { ...BASE_SKILL, id: "s-l0", name: "Rust", currentLevel: 0 };

    const { rerender } = render(
      <SkillTable
        skills={[level4NoProof, pendingNoProof, level0NoProof]}
        canEdit
        onViewDetails={vi.fn()}
        onAssess={onAssess}
        onQuickRate={vi.fn()}
      />,
    );

    const addTerraform = screen.getByRole("button", { name: "Add evidence for Terraform" });
    expect(addTerraform.className).toContain("text-primary");
    await user.click(addTerraform);
    expect(onAssess).toHaveBeenCalledWith(level4NoProof);

    const addK8s = screen.getByRole("button", { name: "Add evidence for Kubernetes" });
    expect(addK8s.className).toContain("text-primary");

    expect(screen.queryByRole("button", { name: "Add evidence for Rust" })).toBeNull();

    // E4: Read-only hides + Add evidence and Edit
    rerender(
      <SkillTable
        skills={[level4NoProof]}
        canEdit={false}
        onViewDetails={vi.fn()}
        onAssess={onAssess}
        onQuickRate={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: /Add evidence/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Edit / })).toBeNull();
  });

  it("shows +n attachment count badge and distinct aria-labels for evidence and external link", () => {
    const multiProof: Skill = {
      ...BASE_SKILL,
      certifiedProof: {
        certificateName: "AWS SAA",
        certificateCode: "SAA-C03",
        issuer: "AWS",
        verifiedDate: "2026-01-10",
        credentialUrl: "https://example.com/cert",
      },
      evidenceNote: "Migrated 12 services",
      evidenceUrl: "https://example.com/rfc",
    };

    render(
      <SkillTable
        skills={[multiProof]}
        onViewDetails={vi.fn()}
        onAssess={vi.fn()}
        onQuickRate={vi.fn()}
      />,
    );

    const badge = screen.getByText("+2");
    expect(badge.getAttribute("title")).toBe("2 more attachments");
    expect(screen.queryByText("+more")).toBeNull();

    const proofBtn = screen.getByRole("button", { name: /View evidence for Cloud Architecture/ });
    const externalLink = screen.getByRole("link", { name: "Open external evidence for Cloud Architecture & AWS Services" });
    expect(proofBtn.getAttribute("aria-label")).not.toBe(externalLink.getAttribute("aria-label"));
  });

  it("shows returned note once in Status cell and omits empty review notes", () => {
    const returnedWithNote: Skill = {
      ...BASE_SKILL,
      id: "s-ret-1",
      name: "System Design",
      verification: "returned",
      reviewNote: "Include architecture diagram",
    };
    const returnedEmptyNote: Skill = {
      ...BASE_SKILL,
      id: "s-ret-2",
      name: "GraphQL",
      verification: "returned",
      reviewNote: "   ",
    };

    render(
      <SkillTable
        skills={[returnedWithNote, returnedEmptyNote]}
        onViewDetails={vi.fn()}
        onAssess={vi.fn()}
        onQuickRate={vi.fn()}
      />,
    );

    expect(screen.getAllByText("Include architecture diagram")).toHaveLength(1);
    expect(screen.queryByText(/Returned:/)).toBeNull();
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

  it("renders clean evidence labels, non-repetitive level descriptions, circular checkmark, and Remove rating action", async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn().mockResolvedValue(true);
    render(
      <SkillAssessmentDialog
        skill={BASE_SKILL}
        onOpenChange={vi.fn()}
        onSave={vi.fn()}
        onRemove={onRemove}
      />,
    );

    // B3: no "(optional)" on Evidence link / Evidence file and no duplicate FieldDescription under dropzone
    expect(screen.getByLabelText("Evidence link")).toBeDefined();
    expect(screen.getByLabelText("Evidence file")).toBeDefined();
    expect(screen.queryByText(/\(optional\)/i)).toBeNull();
    expect(screen.queryByText(/screenshots, reports, or certificates/i)).toBeNull();

    // E4: skill without file shows Dropzone and no Replace button
    expect(screen.getByText(/Drop a file here or choose one/i)).toBeDefined();
    expect(screen.queryByRole("button", { name: "Replace" })).toBeNull();

    // H7 & E6: select level 5 -> circular bg-primary checkmark & concise non-repetitive description
    const level5Radio = screen.getByRole("radio", { name: /^5 · SME \/ Expert/ });
    await user.click(level5Radio);
    expect(level5Radio.getAttribute("aria-checked")).toBe("true");
    const checkBadge = level5Radio.querySelector("span.rounded-full.bg-primary");
    expect(checkBadge).not.toBeNull();
    expect(checkBadge?.getAttribute("aria-hidden")).toBe("true");
    const descSpan = level5Radio.querySelector("span.break-words");
    expect(descSpan).not.toBeNull();
    expect(descSpan?.textContent).not.toContain("SME / Expert");
    expect(descSpan?.className).not.toContain("line-clamp-2");

    // H8: destructive button & confirm dialog both use "Remove rating"
    await user.click(screen.getByRole("button", { name: "Remove rating" }));
    const confirmDialog = screen.getByRole("alertdialog");
    await user.click(within(confirmDialog).getByRole("button", { name: "Remove rating" }));
    await waitFor(() => expect(onRemove).toHaveBeenCalledWith(BASE_SKILL.id));
  });

  it("hides Dropzone when evidence file exists, supports Replace/cancel/validation, and Remove file", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(true);
    const skillWithFile: Skill = {
      ...BASE_SKILL,
      evidenceFileUrl: "https://storage.example.com/evidence.pdf",
    };

    render(
      <SkillAssessmentDialog
        skill={skillWithFile}
        onOpenChange={vi.fn()}
        onSave={onSave}
        onRemove={vi.fn()}
      />,
    );

    // H5: Dropzone hidden; View link, Replace, and Remove file shown
    expect(screen.queryByText(/Drop a file here or choose one/i)).toBeNull();
    expect(screen.getByRole("link", { name: /View uploaded evidence/i })).toBeDefined();
    expect(screen.getByRole("button", { name: "Replace" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Remove file" })).toBeDefined();

    const fileInput = document.getElementById("skill-evidence-file") as HTMLInputElement;
    expect(fileInput).not.toBeNull();

    // E5: cancelling picker (no file selected) keeps existing file intact
    fireEvent.change(fileInput, { target: { files: [] } });
    expect(screen.getByRole("link", { name: /View uploaded evidence/i })).toBeDefined();

    // X1: wrong file type shows error and keeps existing file
    const badFile = new File(["hello"], "notes.txt", { type: "text/plain" });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    expect(screen.getByText(/Only PDF, JPG, PNG or WebP files are accepted/i)).toBeDefined();
    expect(screen.getByRole("link", { name: /View uploaded evidence/i })).toBeDefined();

    // X1: oversized file (> 4 MB) shows error and keeps existing file
    const bigFile = new File([new Uint8Array(4 * 1024 * 1024 + 1)], "big.pdf", { type: "application/pdf" });
    fireEvent.change(fileInput, { target: { files: [bigFile] } });
    expect(screen.getByText(/larger than 4 MB/i)).toBeDefined();
    expect(screen.getByRole("link", { name: /View uploaded evidence/i })).toBeDefined();

    // H6: valid replacement file replaces existing file and saves
    const goodFile = new File(["%PDF-1.4"], "cert.pdf", { type: "application/pdf" });
    fireEvent.change(fileInput, { target: { files: [goodFile] } });
    expect(screen.queryByRole("link", { name: /View uploaded evidence/i })).toBeNull();
    expect(screen.getByText("cert.pdf")).toBeDefined();

    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({
          skillId: skillWithFile.id,
          evidenceFile: goodFile,
          removeEvidenceFile: false,
        }),
      ),
    );
  });
});
