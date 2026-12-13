// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SKILL_FIXTURES } from "../__fixtures__/skills";
import { SkillBatchAssessDialog } from "./skill-batch-assess-dialog";

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
  },
}));

const BACKEND_SKILLS = SKILL_FIXTURES.filter((s) => s.category === "backend");
const RATED_FIRST_TWO = BACKEND_SKILLS.slice(0, 4).map((s, idx) => ({
  ...s,
  currentLevel: (idx < 2 ? 2 : 0) as 0 | 2,
  isSaved: idx < 2,
}));

describe("SkillBatchAssessDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(cleanup);

  it("renders header, counter with spacing, single-row scrollable tabs, hidden Reset and disabled Save when clean", () => {
    render(
      <SkillBatchAssessDialog
        open={true}
        onOpenChange={vi.fn()}
        skills={SKILL_FIXTURES}
        onSave={vi.fn()}
      />,
    );

    expect(screen.getByRole("heading", { name: "Rate skills" })).toBeDefined();
    const counter = screen.getByText(/^\d+ of \d+ rated$/);
    expect(counter).toBeDefined();
    expect(counter.className).toContain("pr-8");
    expect(screen.queryByRole("button", { name: "Reset" })).toBeNull();
    expect((screen.getByRole("button", { name: "Save ratings" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Distributed Systems & Resilient Messaging")).toBeDefined();

    // H1 & E2: category tabs stay on one horizontally scrollable row
    const tablist = screen.getByRole("tablist");
    expect(tablist.className).toContain("flex-nowrap");
    expect(tablist.className).toContain("overflow-x-auto");
    expect(tablist.className).not.toContain("sm:flex-wrap");
    const firstTab = screen.getAllByRole("tab")[0];
    expect(firstTab.className).toContain("shrink-0");
    expect(firstTab.className).toContain("whitespace-nowrap");
  });

  it("switches domain tabs and displays corresponding skills", async () => {
    const user = userEvent.setup();
    render(
      <SkillBatchAssessDialog
        open={true}
        onOpenChange={vi.fn()}
        skills={SKILL_FIXTURES}
        onSave={vi.fn()}
      />,
    );

    await user.click(screen.getByRole("tab", { name: /Frontend & Web/i }));
    expect(screen.getByText("Modern Frontend (Next.js & React)")).toBeDefined();
    expect(screen.queryByText("Distributed Systems & Resilient Messaging")).toBeNull();
  });

  it("saves only changed skills even when other skills remain at 0, and supports rating down to 0", async () => {
    const user = userEvent.setup();
    const handleSaveBatch = vi.fn().mockResolvedValue(true);
    const handleOpenChange = vi.fn();

    render(
      <SkillBatchAssessDialog
        open={true}
        onOpenChange={handleOpenChange}
        skills={RATED_FIRST_TWO}
        onSave={handleSaveBatch}
      />,
    );

    // Change skill 0 from level 2 -> level 0, and skill 2 from level 0 -> level 4 (skill 3 stays 0)
    await user.click(screen.getAllByRole("radio", { name: /Level 0/i })[0]);
    expect(screen.getByRole("button", { name: "Save 1 rating" })).toBeDefined();
    await user.click(screen.getAllByRole("radio", { name: /Level 4/i })[2]);

    const saveBtn = screen.getByRole("button", { name: "Save 2 ratings" }) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(false);
    expect(screen.getByText("2 skills changed. Save to update your profile.")).toBeDefined();

    await user.click(saveBtn);

    await waitFor(() => expect(handleSaveBatch).toHaveBeenCalledTimes(1));
    const saved = handleSaveBatch.mock.calls[0][0];
    expect(saved).toHaveLength(2);
    expect(saved.map((s: { id: string; currentLevel: number }) => [s.id, s.currentLevel])).toEqual([
      [RATED_FIRST_TWO[0].id, 0],
      [RATED_FIRST_TWO[2].id, 4],
    ]);
    expect(handleOpenChange).toHaveBeenCalledWith(false);
  });

  it("shows Saving… while pending and keeps dialog open if onSave returns false", async () => {
    const user = userEvent.setup();
    let resolveSave!: (value: boolean) => void;
    const handleSaveBatch = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          resolveSave = resolve;
        }),
    );
    const handleOpenChange = vi.fn();

    render(
      <SkillBatchAssessDialog
        open={true}
        onOpenChange={handleOpenChange}
        skills={RATED_FIRST_TWO}
        onSave={handleSaveBatch}
      />,
    );

    await user.click(screen.getAllByRole("radio", { name: /Level 3/i })[0]);
    await user.click(screen.getByRole("button", { name: "Save 1 rating" }));

    expect((screen.getByRole("button", { name: "Saving…" }) as HTMLButtonElement).disabled).toBe(true);
    resolveSave(false);

    await waitFor(() =>
      expect((screen.getByRole("button", { name: "Save 1 rating" }) as HTMLButtonElement).disabled).toBe(false),
    );
    expect(handleOpenChange).not.toHaveBeenCalledWith(false);
    // X2: failed save preserves Changed state, Reset button, and Edited badge
    expect(screen.getByRole("button", { name: "Changed (1)" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Reset" })).toBeDefined();
    expect(screen.getByText("Edited")).toBeDefined();
  });

  it("resets unsaved changes back to initial ratings via Reset button", async () => {
    const user = userEvent.setup();
    const { toast } = await import("sonner");

    render(
      <SkillBatchAssessDialog
        open={true}
        onOpenChange={vi.fn()}
        skills={RATED_FIRST_TWO}
        onSave={vi.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: "Reset" })).toBeNull();

    await user.click(screen.getAllByRole("radio", { name: /Level 5/i })[0]);
    await user.click(screen.getAllByRole("radio", { name: /Level 4/i })[1]);
    await user.click(screen.getAllByRole("radio", { name: /Level 3/i })[2]);
    expect(screen.getByRole("button", { name: "Save 3 ratings" })).toBeDefined();
    const resetBtn = screen.getByRole("button", { name: "Reset" }) as HTMLButtonElement;
    expect(resetBtn.disabled).toBe(false);

    await user.click(resetBtn);
    const confirmDialog = screen.getByRole("alertdialog");
    expect(within(confirmDialog).getByText("Reset unsaved ratings?")).toBeDefined();
    await user.click(within(confirmDialog).getByRole("button", { name: "Reset" }));

    expect(screen.queryByRole("button", { name: "Reset" })).toBeNull();
    expect((screen.getByRole("button", { name: "Save ratings" }) as HTMLButtonElement).disabled).toBe(true);
    expect(toast.success).toHaveBeenCalledWith("Ratings reset");
  });

  it("asks to discard changes when closing while dirty", async () => {
    const user = userEvent.setup();
    const handleOpenChange = vi.fn();

    render(
      <SkillBatchAssessDialog
        open={true}
        onOpenChange={handleOpenChange}
        skills={RATED_FIRST_TWO}
        onSave={vi.fn()}
      />,
    );

    await user.click(screen.getAllByRole("radio", { name: /Level 3/i })[0]);
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.getByRole("alertdialog")).toBeDefined();
    await user.click(screen.getByRole("button", { name: "Discard" }));
    expect(handleOpenChange).toHaveBeenCalledWith(false);
  });

  it("shows a saved Level 0 skill with its status instead of 'Not rated'", () => {
    const savedAtZero = [{ ...BACKEND_SKILLS[0], currentLevel: 0 as const, verification: "self_assessed" as const, isSaved: true }];
    render(<SkillBatchAssessDialog open={true} onOpenChange={vi.fn()} skills={savedAtZero} onSave={vi.fn()} />);

    expect(screen.getByText("0 of 1 rated")).toBeDefined();
    expect(screen.queryByText("Not rated")).toBeNull();
  });

  it("filters skills by name, code, and normalized whitespace, and shows clean empty state", () => {
    render(
      <SkillBatchAssessDialog
        open={true}
        onOpenChange={vi.fn()}
        skills={SKILL_FIXTURES}
        onSave={vi.fn()}
      />,
    );

    const searchInput = screen.getByRole("searchbox", { name: "Search all skills" });

    // Matches with extra leading/trailing/internal spaces and mixed case
    fireEvent.change(searchInput, { target: { value: "   fastapi   &   asyncio  " } });
    expect(screen.getByText("Python (FastAPI & AsyncIO)")).toBeDefined();
    expect(screen.queryByText("Distributed Systems & Resilient Messaging")).toBeNull();

    // Matches across domains by skill code (case-insensitive)
    fireEvent.change(searchInput, { target: { value: "  skl-tst-01  " } });
    expect(screen.getByText("Kubernetes & Container Orchestration")).toBeDefined();
    expect(screen.queryByText("Python (FastAPI & AsyncIO)")).toBeNull();

    // Clean trimmed empty state
    fireEvent.change(searchInput, { target: { value: "  NonExistentSkillXYZ  " } });
    expect(screen.getByText(/No skills match “NonExistentSkillXYZ”\./)).toBeDefined();
  }, 15_000);

  it("uses a single scroll container and resets scrollTop on category switch or search", async () => {
    const user = userEvent.setup();
    render(
      <SkillBatchAssessDialog
        open={true}
        onOpenChange={vi.fn()}
        skills={SKILL_FIXTURES}
        onSave={vi.fn()}
      />,
    );

    const tableContainer = document.querySelector<HTMLElement>('[data-slot="table-container"]');
    expect(tableContainer?.className).toContain("overflow-visible");

    const scrollContainer = tableContainer?.parentElement;
    expect(scrollContainer?.className).toContain("overscroll-contain");
    expect(scrollContainer).not.toBeNull();

    // Simulate scrolling down then switching tabs
    scrollContainer!.scrollTop = 240;
    await user.click(screen.getByRole("tab", { name: /Frontend & Web/i }));
    expect(scrollContainer!.scrollTop).toBe(0);

    // Simulate scrolling down then searching
    scrollContainer!.scrollTop = 180;
    fireEvent.change(screen.getByRole("searchbox", { name: "Search all skills" }), { target: { value: "Kafka" } });
    expect(scrollContainer!.scrollTop).toBe(0);
  });

  it("defaults unrated skills to Level 0 (muted pill), allows downgrading 1–5 to 0, and keeps header and tab counts in sync", async () => {
    const user = userEvent.setup();
    const handleSave = vi.fn().mockResolvedValue(true);
    const twoSkills = [
      { ...BACKEND_SKILLS[0], currentLevel: 3 as const, verification: "self_assessed" as const, isSaved: true },
      { ...BACKEND_SKILLS[1], currentLevel: 0 as const, verification: "self_assessed" as const, isSaved: false },
    ];

    render(
      <SkillBatchAssessDialog
        open={true}
        onOpenChange={vi.fn()}
        skills={twoSkills}
        onSave={handleSave}
      />,
    );

    // Header and Backend tab both count skills rated 1–5 (1/2)
    expect(screen.getByText("1 of 2 rated")).toBeDefined();
    expect(screen.getByRole("tab", { name: /Backend & Systems 1\/2/i })).toBeDefined();

    // Unrated row (second radiogroup) defaults to Level 0 checked with muted styling (not bg-primary)
    const groups = screen.getAllByRole("radiogroup");
    const unratedRadios = within(groups[1]).getAllByRole("radio");
    expect(unratedRadios[0].getAttribute("aria-checked")).toBe("true");
    expect(unratedRadios[0].className).toContain("bg-muted");
    expect(unratedRadios[0].className).not.toContain("bg-primary");

    // Rated row (first radiogroup) has Level 3 checked with primary styling
    const ratedRadios = within(groups[0]).getAllByRole("radio");
    expect(ratedRadios[3].getAttribute("aria-checked")).toBe("true");
    expect(ratedRadios[3].className).toContain("bg-primary");

    // Downgrading the Level 3 skill to 0 updates both header and tab count to 0/2 and saves cleanly
    await user.click(ratedRadios[0]);
    expect(screen.getByText("0 of 2 rated")).toBeDefined();
    expect(screen.getByRole("tab", { name: /Backend & Systems 0\/2/i })).toBeDefined();
    expect(screen.getByText("Edited")).toBeDefined();

    await user.click(screen.getByRole("button", { name: "Save 1 rating" }));
    await waitFor(() => expect(handleSave).toHaveBeenCalledTimes(1));
    expect(handleSave.mock.calls[0][0]).toEqual([
      expect.objectContaining({ id: twoSkills[0].id, currentLevel: 0, isSaved: true }),
    ]);
  });

  it("supports All/Unrated/Changed filter chips, cross-domain Changed review, Next domain button, and Level 5 / downgrade notices", async () => {
    const user = userEvent.setup();
    const certifiedBackend = {
      ...BACKEND_SKILLS[0],
      currentLevel: 5 as const,
      verification: "certified" as const,
      certifiedProof: undefined,
      isSaved: true,
    };
    const unratedBackend = {
      ...BACKEND_SKILLS[1],
      currentLevel: 0 as const,
      verification: "self_assessed" as const,
      isSaved: false,
    };
    const frontendSkill = {
      ...SKILL_FIXTURES.find((s) => s.category === "frontend")!,
      currentLevel: 0 as const,
      verification: "self_assessed" as const,
      isSaved: false,
    };

    render(
      <SkillBatchAssessDialog
        open={true}
        onOpenChange={vi.fn()}
        skills={[certifiedBackend, unratedBackend, frontendSkill]}
        onSave={vi.fn()}
      />,
    );

    // Downgrade certified Level 5 -> Level 3 shows "Reverts to self-rated"
    const firstGroup = screen.getAllByRole("radiogroup")[0];
    await user.click(within(firstGroup).getByRole("radio", { name: /^Level 3/i }));
    expect(screen.getByText("Reverts to self-rated")).toBeDefined();

    // Unrated chip filters to only the unrated backend skill
    await user.click(screen.getByRole("button", { name: "Unrated" }));
    expect(screen.queryByText(certifiedBackend.name)).toBeNull();
    expect(screen.getByText(unratedBackend.name)).toBeDefined();

    // Rating it here keeps the row in view until the dialog is reopened
    await user.click(within(screen.getByRole("radiogroup")).getByRole("radio", { name: /^Level 2/i }));
    expect(screen.getByText(unratedBackend.name)).toBeDefined();
    await user.click(within(screen.getByRole("radiogroup")).getByRole("radio", { name: /^Level 0/i }));

    // Advance via "Next:" button to next domain and switch back to All
    await user.click(screen.getByRole("button", { name: "All" }));
    await user.click(screen.getByRole("button", { name: /^Next:/i }));
    expect(screen.getByText(frontendSkill.name)).toBeDefined();

    // Rate frontend skill to Level 5 -> footer shows manager review notice
    const frontendGroup = screen.getByRole("radiogroup");
    await user.click(within(frontendGroup).getByRole("radio", { name: /^Level 5/i }));
    expect(screen.getByText("1 Level 5 rating will be sent for manager review.")).toBeDefined();

    // Changed (2) chip shows both changed skills across domains with domain labels
    await user.click(screen.getByRole("button", { name: "Changed (2)" }));
    expect(screen.getByText(certifiedBackend.name)).toBeDefined();
    expect(screen.getByText(frontendSkill.name)).toBeDefined();
    expect(screen.getByText("Backend & Systems")).toBeDefined();
    expect(screen.getByText("Frontend & Web")).toBeDefined();
  });

  it("toggles inline description expansion when clicking a skill cell", async () => {
    const user = userEvent.setup();
    render(
      <SkillBatchAssessDialog
        open={true}
        onOpenChange={vi.fn()}
        skills={[RATED_FIRST_TWO[0]]}
        onSave={vi.fn()}
      />,
    );

    const toggleBtn = screen.getByRole("button", { name: new RegExp(RATED_FIRST_TWO[0].name) });
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");
    await user.click(toggleBtn);
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("true");
  });

  it("scrolls the newly active domain tab into view on click or ArrowRight (TC-04)", async () => {
    const user = userEvent.setup();
    const scrollIntoViewMock = vi.fn();
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    try {
      render(
        <SkillBatchAssessDialog
          open={true}
          onOpenChange={vi.fn()}
          skills={SKILL_FIXTURES}
          onSave={vi.fn()}
        />,
      );

      await user.click(screen.getByRole("tab", { name: /Frontend & Web/i }));
      expect(scrollIntoViewMock).toHaveBeenCalledWith({
        behavior: "smooth",
        block: "nearest",
        inline: "nearest",
      });

      scrollIntoViewMock.mockClear();
      // Programmatic domain advance ("Next:" button) also scrolls the newly active tab into view
      await user.click(screen.getByRole("button", { name: /^Next:/i }));
      expect(scrollIntoViewMock).toHaveBeenCalledWith({
        behavior: "smooth",
        block: "nearest",
        inline: "nearest",
      });

      // Keyboard navigation (focus moving onto a tab via ArrowRight) also scrolls that tab into view
      scrollIntoViewMock.mockClear();
      const fourthTab = screen.getAllByRole("tab")[3];
      fourthTab.focus();
      expect(scrollIntoViewMock).toHaveBeenCalledWith({
        behavior: "smooth",
        block: "nearest",
        inline: "nearest",
      });
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView;
    }
  });
});
