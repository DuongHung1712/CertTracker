// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SKILL_CATEGORIES } from "../schema";
import type { Skill, SkillsWorkspaceData } from "../types";
import { SkillsView } from "./skills-view";

const quickRateSkill = vi.fn();
const saveSkillAssessment = vi.fn();
const batchSaveSkillAssessments = vi.fn();
const removeMemberSkill = vi.fn();
const reviewMemberSkill = vi.fn();

vi.mock("@/features/skills/actions", () => ({
  quickRateSkill: (...args: unknown[]) => quickRateSkill(...args),
  saveSkillAssessment: (...args: unknown[]) => saveSkillAssessment(...args),
  batchSaveSkillAssessments: (...args: unknown[]) => batchSaveSkillAssessments(...args),
  removeMemberSkill: (...args: unknown[]) => removeMemberSkill(...args),
  reviewMemberSkill: (...args: unknown[]) => reviewMemberSkill(...args),
}));

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
  },
}));

const SKILL_AWS: Skill = {
  id: "5eed0000-0000-0000-0000-00000000a201",
  code: "SKL-CLD-01",
  name: "Cloud Architecture & AWS Services",
  category: "cloud",
  description: "Designing AWS VPCs, IAM boundaries, and serverless workloads.",
  currentLevel: 4,
  verification: "certified",
  certifiedProof: {
    certificateName: "AWS Certified Solutions Architect - Associate",
    certificateCode: "",
    issuer: "Amazon Web Services",
    verifiedDate: "2026-06-15",
    expiryDate: "2029-06-15",
    credentialUrl: "/api/records/5eed0000-0000-0000-0000-00000000c001/evidence",
  },
  yearsOfExperience: 4,
  lastEvaluatedAt: "2026-10-15",
  evidenceNote: "Production EKS migration",
  isSaved: true,
};

const SKILL_TS: Skill = {
  id: "5eed0000-0000-0000-0000-00000000a205",
  code: "SKL-FED-02",
  name: "TypeScript & Type-Level Design",
  category: "frontend",
  description: "Strict type systems and schema validation.",
  currentLevel: 3,
  verification: "self_assessed",
  yearsOfExperience: 3,
  lastEvaluatedAt: "2026-10-18",
  isSaved: true,
};

const SKILL_K8S: Skill = {
  id: "5eed0000-0000-0000-0000-00000000a202",
  code: "SKL-CLD-02",
  name: "Kubernetes & Container Orchestration",
  category: "cloud",
  description: "Managing workloads and pod disruption budgets.",
  currentLevel: 5,
  verification: "pending_review",
  yearsOfExperience: 5,
  lastEvaluatedAt: "2026-11-15",
  evidenceNote: "Multi-region cluster architecture RFC",
  isSaved: true,
};

const SKILL_PYTHON_UNSAVED: Skill = {
  id: "5eed0000-0000-0000-0000-00000000a217",
  code: "SKL-BED-05",
  name: "Python (FastAPI & AsyncIO)",
  category: "backend",
  description: "Async Python services and Pydantic validation.",
  currentLevel: 0,
  verification: "self_assessed",
  yearsOfExperience: 0,
  lastEvaluatedAt: "",
  isSaved: false,
};

function makeWorkspace(overrides: Partial<Extract<SkillsWorkspaceData, { status: "ok" }>> = {}): Extract<SkillsWorkspaceData, { status: "ok" }> {
  const catalogSkills = overrides.catalogSkills ?? [SKILL_AWS, SKILL_TS, SKILL_K8S, SKILL_PYTHON_UNSAVED];
  const profileSkills = overrides.profileSkills ?? catalogSkills.filter((s) => s.isSaved);
  return {
    status: "ok",
    targetMember: {
      id: "5eed0000-0000-0000-0000-00000000b003",
      code: "M003",
      fullName: "Le Minh Chau",
      teamName: "Team Cloud",
    },
    benchmark: {
      roleName: "Senior Software Engineer",
      teamName: "Team Cloud",
      experienceLevel: "4 years of experience",
      description: "4 years of experience. Rate skills from 0 to 5 and keep certificates linked for certified status.",
    },
    profileSkills,
    catalogSkills,
    canEdit: true,
    canReview: false,
    isOwnProfile: true,
    pendingReviews: [],
    ...overrides,
  };
}

describe("SkillsView", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    quickRateSkill.mockResolvedValue({ ok: true, data: { id: "ms-1", verificationStatus: "self_assessed" } });
    saveSkillAssessment.mockResolvedValue({ ok: true, data: { id: "ms-1", verificationStatus: "self_assessed" } });
    batchSaveSkillAssessments.mockResolvedValue({ ok: true, data: { count: 1 } });
    removeMemberSkill.mockResolvedValue({ ok: true, data: null });
    reviewMemberSkill.mockResolvedValue({ ok: true, data: null });
  });

  afterEach(cleanup);

  it("renders member name banner, four KPIs, and saved skills while keeping unsaved catalogue skills off the main grid", () => {
    render(<SkillsView workspace={makeWorkspace()} />);

    expect(screen.getByRole("heading", { level: 2, name: "Le Minh Chau" })).toBeDefined();
    expect(screen.getByText("Senior Software Engineer · Team Cloud · 4 years of experience")).toBeDefined();
    expect(screen.queryByText("M003")).toBeNull();
    expect(screen.getByText("Average level")).toBeDefined();
    expect(screen.getByText("Level 4 or higher")).toBeDefined();
    expect(screen.getByText("Waiting for review", { selector: "dt" })).toBeDefined();
    expect(screen.getByText("Certified", { selector: "dt" })).toBeDefined();
    expect(screen.queryByText("Returned", { selector: "dt" })).toBeNull();

    // H13: concise KPI hints without legacy copy
    expect(screen.getByText("3 of 4 skills rated")).toBeDefined();
    expect(screen.getByText("33% of rated skills")).toBeDefined();
    expect(screen.getByText("Level 5, needs manager approval")).toBeDefined();
    expect(screen.queryByText(/catalog skills rated/i)).toBeNull();
    expect(screen.queryByText(/level 5 needs manager review/i)).toBeNull();

    expect(screen.getByText("Cloud Architecture & AWS Services")).toBeDefined();
    expect(screen.getByText("TypeScript & Type-Level Design")).toBeDefined();
    expect(screen.queryByText("Python (FastAPI & AsyncIO)")).toBeNull();
  });

  it("omits missing role, team, or experience cleanly without placeholder text or dangling separators", () => {
    const { rerender } = render(
      <SkillsView
        workspace={makeWorkspace({
          benchmark: {
            roleName: null,
            teamName: "Cloud",
            experienceLevel: "4 years of experience",
            description: "Rate each skill from 0 to 5 and attach evidence.",
          },
        })}
      />,
    );

    expect(screen.queryByText(/not set/i)).toBeNull();
    expect(screen.getByText("Team Cloud · 4 years of experience")).toBeDefined();

    rerender(
      <SkillsView
        workspace={makeWorkspace({
          benchmark: {
            roleName: null,
            teamName: "",
            experienceLevel: "4 years of experience",
            description: "Rate each skill from 0 to 5 and attach evidence.",
          },
          catalogSkills: [],
          profileSkills: [],
        })}
      />,
    );
    expect(screen.getByText("4 years of experience")).toBeDefined();
    expect(screen.queryByText(/undefined/)).toBeNull();
    // E9: catalogTotal === 0 falls back to 0–5 scale
    expect(screen.getByText("0–5 scale")).toBeDefined();
  });

  it("filters skills via interactive KPI tiles, syncs with status dropdown, and keeps category tab counts accurate", async () => {
    const user = userEvent.setup();
    const returnedSkill: Skill = {
      ...SKILL_TS,
      id: "5eed0000-0000-0000-0000-00000000a209",
      name: "Docker & Containers",
      category: "devops",
      currentLevel: 4,
      verification: "returned",
      reviewNote: "Add production metrics",
    };

    render(
      <SkillsView
        workspace={makeWorkspace({
          catalogSkills: [SKILL_AWS, SKILL_TS, SKILL_K8S, returnedSkill, SKILL_PYTHON_UNSAVED],
        })}
      />,
    );

    // H8: Returned KPI tile appears when returnedCount > 0
    const certifiedBtn = screen.getByRole("button", { name: /^Certified:/ });
    const pendingBtn = screen.getByRole("button", { name: /^Waiting for review:/ });
    const returnedBtn = screen.getByRole("button", { name: /^Returned:/ });

    // H9: Category tab counts are in dedicated tabular-nums badges
    const allTab = screen.getByRole("tab", { name: /All skills/i });
    const allBadge = allTab.querySelector("span");
    expect(allBadge?.className).toContain("tabular-nums");
    expect(allBadge?.className).toContain("bg-primary/10");
    expect(allBadge?.textContent).toBe("4");

    // H5: Click Certified KPI
    await user.click(certifiedBtn);
    expect(certifiedBtn.getAttribute("aria-pressed")).toBe("true");
    expect(certifiedBtn.closest("[data-slot='kpi-tile']")?.getAttribute("data-active")).toBe("true");
    expect(screen.getByText("Cloud Architecture & AWS Services")).toBeDefined();
    expect(screen.queryByText("TypeScript & Type-Level Design")).toBeNull();
    // E6: Tab counts reflect active filter
    expect(allTab.querySelector("span")?.textContent).toBe("1");

    // E6 & E7: Switching to a category with 0 matching items keeps status filter and shows empty state
    await user.click(screen.getByRole("tab", { name: /Frontend & Web/i }));
    expect(screen.getByText("No skills match these filters")).toBeDefined();
    expect(certifiedBtn.getAttribute("aria-pressed")).toBe("true");

    // H6 & E7: Clicking Certified again clears status filter
    await user.click(certifiedBtn);
    expect(certifiedBtn.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByText("TypeScript & Type-Level Design")).toBeDefined();

    // H8: Clicking Returned KPI filters to returned skill
    await user.click(screen.getByRole("tab", { name: /All skills/i }));
    await user.click(returnedBtn);
    expect(returnedBtn.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Docker & Containers")).toBeDefined();
    expect(screen.queryByText("Cloud Architecture & AWS Services")).toBeNull();

    // E10: Accessible name includes hint; tile has focus ring class; Space and Enter toggle KPI filter
    expect(certifiedBtn.getAttribute("aria-label")).toContain("25% of rated skills");
    expect(pendingBtn.closest("[data-slot='kpi-tile']")?.className).toContain("has-[:focus-visible]:ring-[3px]");
    pendingBtn.focus();
    expect(document.activeElement).toBe(pendingBtn);
    await user.keyboard(" ");
    expect(pendingBtn.getAttribute("aria-pressed")).toBe("true");
    expect(returnedBtn.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByText("Kubernetes & Container Orchestration")).toBeDefined();

    await user.keyboard("{Enter}");
    expect(pendingBtn.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByText("TypeScript & Type-Level Design")).toBeDefined();
  });

  it("keeps Returned KPI tile visible when activeStatus is returned even if returnedCount is 0 so filter can be cleared", async () => {
    const user = userEvent.setup();
    render(<SkillsView workspace={makeWorkspace()} initialStatus="returned" />);

    expect(screen.getByText("No skills match these filters")).toBeDefined();
    const returnedBtn = screen.getByRole("button", { name: /^Returned:/ });
    expect(returnedBtn.getAttribute("aria-pressed")).toBe("true");

    await user.click(returnedBtn);
    expect(screen.queryByRole("button", { name: /^Returned:/ })).toBeNull();
    expect(screen.getByText("Cloud Architecture & AWS Services")).toBeDefined();
  });

  it("syncs status filter when initialStatus changes on rerender (P1-4)", () => {
    const returnedSkill: Skill = {
      ...SKILL_TS,
      id: "5eed0000-0000-0000-0000-00000000a209",
      name: "Docker & Containers",
      category: "devops",
      currentLevel: 4,
      verification: "returned",
      reviewNote: "Add production metrics",
    };
    const workspace = makeWorkspace({
      catalogSkills: [SKILL_AWS, returnedSkill],
    });
    const { rerender } = render(<SkillsView workspace={workspace} initialStatus="all" />);
    expect(screen.getByText("Cloud Architecture & AWS Services")).toBeDefined();
    expect(screen.getByText("Docker & Containers")).toBeDefined();

    rerender(<SkillsView workspace={workspace} initialStatus="returned" />);
    expect(screen.queryByText("Cloud Architecture & AWS Services")).toBeNull();
    expect(screen.getByText("Docker & Containers")).toBeDefined();
  });

  it("renders empty profile state with Start rating skills CTA when member has zero saved skills", () => {
    render(
      <SkillsView
        workspace={makeWorkspace({
          profileSkills: [],
          catalogSkills: [SKILL_PYTHON_UNSAVED],
        })}
      />,
    );

    expect(screen.getByText("No skills rated yet")).toBeDefined();
    expect(screen.getByRole("button", { name: "Start rating skills" })).toBeDefined();
    expect(screen.queryByText("No skills match these filters")).toBeNull();
  });

  it("filters by category tab, searches, clears filters, and starts in table view and switches to cards", async () => {
    const user = userEvent.setup();
    render(<SkillsView workspace={makeWorkspace()} />);

    await user.click(screen.getByRole("tab", { name: /Cloud & Infrastructure/i }));
    expect(screen.getByText("Cloud Architecture & AWS Services")).toBeDefined();
    expect(screen.queryByText("TypeScript & Type-Level Design")).toBeNull();

    await user.click(screen.getByRole("tab", { name: /All skills/i }));
    await user.type(screen.getByRole("searchbox", { name: "Search name, description, certificate…" }), "nothing-like-this");
    expect(screen.getByText("No skills match these filters")).toBeDefined();
    await user.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByText("TypeScript & Type-Level Design")).toBeDefined();

    expect(screen.getByRole("table")).toBeDefined();
    expect(screen.getByRole("columnheader", { name: /Your level/ })).toBeDefined();
    await user.click(screen.getByRole("button", { name: "Card view" }));
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("opens detail dialog with View certificate link and omits empty certificateCode", async () => {
    const user = userEvent.setup();
    render(<SkillsView workspace={makeWorkspace()} />);

    await user.click(screen.getByRole("button", { name: "Cloud Architecture & AWS Services" }));
    expect(screen.getByRole("link", { name: /View certificate/ })).toBeDefined();
    expect(screen.queryByText(/Check credential/i)).toBeNull();
    expect(screen.getByText("Amazon Web Services · issued 15/06/2026 · valid until 15/06/2029")).toBeDefined();

    await user.click(screen.getByRole("button", { name: "Edit rating" }));
    expect(screen.getByRole("heading", { name: "Rate Cloud Architecture & AWS Services" })).toBeDefined();
  });

  it("optimistically updates quick-rate and rolls back with duration Infinity toast on server error", async () => {
    const user = userEvent.setup();
    const { toast } = await import("sonner");
    quickRateSkill.mockResolvedValueOnce({ ok: false, error: "Could not save rating." });

    render(<SkillsView workspace={makeWorkspace()} />);

    await user.click(screen.getByRole("button", { name: "Card view" }));
    const tsCard = screen.getByText("TypeScript & Type-Level Design").closest("article")!;
    await user.click(within(tsCard).getByRole("radio", { name: /^Level 4/ }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Could not save rating.", { duration: Infinity });
    });
    // Rolled back only TS to level 3
    expect(within(tsCard).getByRole("radio", { name: /^Level 3/ }).getAttribute("aria-checked")).toBe("true");
  });

  it("rolls back only the failing skill when another skill was updated concurrently", async () => {
    const user = userEvent.setup();
    const { toast } = await import("sonner");
    let rejectFirst!: (val: { ok: false; error: string }) => void;
    quickRateSkill
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            rejectFirst = resolve;
          }),
      )
      .mockResolvedValueOnce({ ok: true, data: { id: "ms-aws", verificationStatus: "certified" } });

    render(<SkillsView workspace={makeWorkspace()} />);

    await user.click(screen.getByRole("button", { name: "Card view" }));
    const tsCard = screen.getByRole("button", { name: "TypeScript & Type-Level Design" }).closest("article")!;
    const awsCard = screen.getByRole("button", { name: "Cloud Architecture & AWS Services" }).closest("article")!;

    await user.click(within(tsCard).getByRole("radio", { name: /^Level 4/ }));
    await user.click(within(awsCard).getByRole("radio", { name: /^Level 3/ }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Change level" }));

    rejectFirst({ ok: false, error: "Could not save TS." });

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Could not save TS.", { duration: Infinity });
    });
    expect(within(tsCard).getByRole("radio", { name: /^Level 3/ }).getAttribute("aria-checked")).toBe("true");
    expect(within(awsCard).getByRole("radio", { name: /^Level 3/ }).getAttribute("aria-checked")).toBe("true");
  });

  it("submits Level 5 assessment without preview copy, keeps dialog open on error, and removes saved skills", async () => {
    const user = userEvent.setup();
    const { toast } = await import("sonner");
    saveSkillAssessment.mockResolvedValueOnce({ ok: false, error: "Save failed." });

    render(<SkillsView workspace={makeWorkspace()} />);

    await user.click(screen.getByRole("button", { name: "Edit TypeScript & Type-Level Design" }));
    await user.click(screen.getByRole("radio", { name: /^5 ·/ }));
    expect(screen.getByText(/Level 5 needs your manager/)).toBeDefined();
    await user.click(screen.getByRole("button", { name: "Send for review" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Save failed.", { duration: Infinity }));
    expect(screen.getByRole("heading", { name: "Rate TypeScript & Type-Level Design" })).toBeDefined();

    saveSkillAssessment.mockResolvedValueOnce({ ok: true, data: { id: "ms-ts", verificationStatus: "pending_review" } });
    await user.click(screen.getByRole("button", { name: "Send for review" }));

    await waitFor(() =>
      expect(toast.success).toHaveBeenLastCalledWith("TypeScript & Type-Level Design set to level 5, waiting for manager review"),
    );
    expect(toast.success).not.toHaveBeenCalledWith(expect.stringContaining("Preview only"));

    // Remove skill via confirmation dialog
    await user.click(screen.getByRole("button", { name: "Edit TypeScript & Type-Level Design" }));
    await user.click(screen.getByRole("button", { name: "Remove rating" }));
    expect(screen.getByRole("alertdialog")).toBeDefined();
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Remove rating" }));

    await waitFor(() => expect(removeMemberSkill).toHaveBeenCalledWith({ skillId: SKILL_TS.id }));
    await waitFor(() => expect(screen.queryByText("TypeScript & Type-Level Design")).toBeNull());
  });

  it("batch-saves a partial subset of skills from Start rating skills", async () => {
    const user = userEvent.setup();
    render(
      <SkillsView
        workspace={makeWorkspace({
          profileSkills: [],
          catalogSkills: [SKILL_PYTHON_UNSAVED],
        })}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Start rating skills" }));
    await user.click(screen.getByRole("radio", { name: /^Level 3/ }));
    await user.click(screen.getByRole("button", { name: "Save 1 rating" }));

    await waitFor(() =>
      expect(batchSaveSkillAssessments).toHaveBeenCalledWith({
        items: [{ skillId: SKILL_PYTHON_UNSAVED.id, level: 3 }],
      }),
    );
    await waitFor(() => expect(screen.getByText("Python (FastAPI & AsyncIO)")).toBeDefined());
  });

  it("lets a manager approve and return Level 5 skills and shows returned note", async () => {
    const user = userEvent.setup();
    const skillGo: Skill = {
      ...SKILL_K8S,
      id: "5eed0000-0000-0000-0000-00000000a206",
      code: "SKL-BED-01",
      name: "Go Microservices",
      category: "backend",
    };

    render(
      <SkillsView
        workspace={makeWorkspace({
          canEdit: false,
          canReview: true,
          isOwnProfile: false,
          catalogSkills: [SKILL_K8S, skillGo, SKILL_TS],
        })}
      />,
    );

    expect(screen.queryByRole("button", { name: "Rate skills" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Edit / })).toBeNull();

    // Approve Go Microservices at Level 5
    await user.click(screen.getByRole("button", { name: "Card view" }));
    const goCard = screen.getByRole("button", { name: "Go Microservices" }).closest("article")!;
    await user.click(within(goCard).getByRole("button", { name: /^Approve/ }));
    await waitFor(() =>
      expect(reviewMemberSkill).toHaveBeenCalledWith({
        memberId: "5eed0000-0000-0000-0000-00000000b003",
        skillId: skillGo.id,
        decision: "approve",
        note: undefined,
      }),
    );
    await waitFor(() => expect(within(goCard).getByText("Certified")).toBeDefined());

    // Return Kubernetes with required note validation
    const k8sCard = screen.getByRole("button", { name: "Kubernetes & Container Orchestration" }).closest("article")!;
    await user.click(within(k8sCard).getByRole("button", { name: /^Return/ }));
    const alertDialog = screen.getByRole("alertdialog");
    await user.click(within(alertDialog).getByRole("button", { name: "Return" }));
    expect(within(alertDialog).getByText("Write what the member should fix.")).toBeDefined();

    await user.type(within(alertDialog).getByLabelText(/What should the member fix/), "Add disaster recovery plan");
    await user.click(within(alertDialog).getByRole("button", { name: "Return" }));

    await waitFor(() =>
      expect(reviewMemberSkill).toHaveBeenCalledWith({
        memberId: "5eed0000-0000-0000-0000-00000000b003",
        skillId: SKILL_K8S.id,
        decision: "return",
        note: "Add disaster recovery plan",
      }),
    );
    await waitFor(() => expect(screen.getByText("Add disaster recovery plan")).toBeDefined());
    // H12: Only one Returned status label on the card
    expect(within(k8sCard).getAllByText(/Returned/)).toHaveLength(1);
    // Viewing another member shows MemberCode and allows KPI filtering
    expect(screen.getByText("M003")).toBeDefined();
    expect(screen.getByText("Level 5, awaiting endorsement")).toBeDefined();
    await user.click(screen.getByRole("button", { name: /^Certified:/ }));
    expect(screen.getByText("Go Microservices")).toBeDefined();
    expect(screen.queryByText("TypeScript & Type-Level Design")).toBeNull();
  });

  it("renders pending review queue on manager own overview and approves inline", async () => {
    const user = userEvent.setup();
    render(
      <SkillsView
        workspace={makeWorkspace({
          pendingReviews: [
            {
              id: "rev-1",
              memberId: "5eed0000-0000-0000-0000-00000000b003",
              memberCode: "M003",
              memberName: "Le Minh Chau",
              teamName: "Team Cloud",
              skillId: SKILL_K8S.id,
              skillCode: SKILL_K8S.code,
              skillName: SKILL_K8S.name,
              category: "cloud",
              evidenceNote: "Multi-region RFC",
              yearsOfExperience: 5,
              lastEvaluatedAt: "2026-11-15",
            },
          ],
        })}
      />,
    );

    const queue = screen.getByRole("region", { name: "Waiting for your review" });
    expect(within(queue).getByRole("link", { name: "Le Minh Chau" }).getAttribute("href")).toBe(
      "/skills?memberId=5eed0000-0000-0000-0000-00000000b003",
    );

    await user.click(within(queue).getByRole("button", { name: /Approve/ }));
    await waitFor(() =>
      expect(reviewMemberSkill).toHaveBeenCalledWith({
        memberId: "5eed0000-0000-0000-0000-00000000b003",
        skillId: SKILL_K8S.id,
        decision: "approve",
        note: undefined,
      }),
    );
    await waitFor(() => expect(screen.queryByRole("region", { name: "Waiting for your review" })).toBeNull());
  });

  it("renders single-row horizontally scrollable category tabs with scroll arrows, passive:false wheel, and scrollIntoView (TC-03, TC-03b, TC-04)", async () => {
    const user = userEvent.setup();
    const allCategorySkills: Skill[] = SKILL_CATEGORIES.map((c, idx) => ({
      ...SKILL_AWS,
      id: `5eed0000-0000-0000-0000-00000000f${String(idx + 1).padStart(3, "0")}`,
      code: `SKL-T-${idx + 1}`,
      name: `Skill ${c.label}`,
      category: c.id,
      isSaved: true,
    }));

    const scrollIntoViewMock = vi.fn();
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoViewMock;
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      render(<SkillsView workspace={makeWorkspace({ catalogSkills: allCategorySkills })} />);

      const tablist = screen.getByRole("tablist");
      expect(tablist.className).toContain("flex-nowrap");
      expect(tablist.className).toContain("overflow-x-auto");
      expect(tablist.className).not.toContain("flex-wrap");
      // 1 "All skills" + all categories
      expect(screen.getAllByRole("tab")).toHaveLength(SKILL_CATEGORIES.length + 1);

      // Simulate horizontal overflow: at scrollLeft=0 only right arrow shows
      Object.defineProperty(tablist, "clientWidth", { configurable: true, value: 300 });
      Object.defineProperty(tablist, "scrollWidth", { configurable: true, value: 900 });
      Object.defineProperty(tablist, "scrollLeft", { configurable: true, writable: true, value: 0 });
      fireEvent.scroll(tablist);
      expect(screen.queryByRole("button", { name: "Scroll categories left" })).toBeNull();
      expect(screen.getByRole("button", { name: "Scroll categories right" })).toBeDefined();

      // Wheel vertically translates to horizontal scrollLeft without passive listener errors
      const wheelEvent = new WheelEvent("wheel", { deltaY: 120, cancelable: true });
      tablist.dispatchEvent(wheelEvent);
      expect(tablist.scrollLeft).toBe(120);
      expect(wheelEvent.defaultPrevented).toBe(true);
      expect(errorSpy).not.toHaveBeenCalled();

      // Mid-scroll shows both arrows; end-scroll hides right arrow
      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Scroll categories left" })).toBeDefined();
        expect(screen.getByRole("button", { name: "Scroll categories right" })).toBeDefined();
      });
      tablist.scrollLeft = 600;
      fireEvent.scroll(tablist);
      expect(screen.getByRole("button", { name: "Scroll categories left" })).toBeDefined();
      expect(screen.queryByRole("button", { name: "Scroll categories right" })).toBeNull();

      // TC-04: switching tab calls scrollIntoView with smooth/nearest options
      await user.click(screen.getByRole("tab", { name: /Frontend & Web/i }));
      expect(scrollIntoViewMock).toHaveBeenCalledWith({
        behavior: "smooth",
        block: "nearest",
        inline: "nearest",
      });
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView;
      errorSpy.mockRestore();
    }
  });

  it("ensures KPI filter, skill name, View evidence, and View uploaded evidence targets have min-h-6 min-w-6 (TC-06)", async () => {
    const user = userEvent.setup();
    const skillWithFile: Skill = {
      ...SKILL_AWS,
      evidenceFileUrl: "/api/skills/evidence/test.pdf",
    };
    render(<SkillsView workspace={makeWorkspace({ catalogSkills: [skillWithFile, SKILL_TS] })} />);

    // Interactive KPI filter button has min-h-6 min-w-6 and aria-pressed
    const certifiedBtn = screen.getByRole("button", { name: /^Certified:/ });
    expect(certifiedBtn.className).toContain("min-h-6");
    expect(certifiedBtn.className).toContain("min-w-6");
    expect(certifiedBtn.getAttribute("aria-pressed")).toBe("false");

    // Non-filter KPI tiles ("Average level", "Level 4 or higher") are not buttons
    expect(screen.queryByRole("button", { name: /^Average level:/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Level 4 or higher:/ })).toBeNull();

    // Skill name button and View evidence button in table
    const skillNameBtn = screen.getByRole("button", { name: skillWithFile.name });
    expect(skillNameBtn.className).toContain("min-h-6");
    expect(skillNameBtn.className).toContain("min-w-6");

    const viewEvidenceBtn = screen.getByRole("button", { name: new RegExp(`^View evidence for ${skillWithFile.name}`) });
    expect(viewEvidenceBtn.className).toContain("min-h-6");
    expect(viewEvidenceBtn.className).toContain("min-w-6");

    // Open Edit assessment dialog and verify "View uploaded evidence" link has min-h-6 min-w-6
    const row = skillNameBtn.closest("tr")!;
    await user.click(within(row).getByRole("button", { name: new RegExp(`^Edit ${skillWithFile.name}`) }));
    const evidenceLink = await screen.findByRole("link", { name: "View uploaded evidence" });
    expect(evidenceLink.className).toContain("min-h-6");
    expect(evidenceLink.className).toContain("min-w-6");
  });
});
