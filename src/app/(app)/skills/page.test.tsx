import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PendingSkillReview, SkillsWorkspaceData } from "@/features/skills/types";

const getCurrentUser = vi.fn();
const loadSkillsWorkspace = vi.fn<(...args: unknown[]) => Promise<SkillsWorkspaceData>>();
const listPendingSkillReviews = vi.fn<(...args: unknown[]) => Promise<PendingSkillReview[]>>();
const listSkillDirectoryMembers = vi.fn(async () => []);

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

vi.mock("@/features/auth/queries", () => ({
  getCurrentUser: () => getCurrentUser(),
}));

vi.mock("@/features/skills/queries", () => ({
  loadSkillsWorkspace: (...args: unknown[]) => loadSkillsWorkspace(...args),
  listPendingSkillReviews: (...args: unknown[]) => listPendingSkillReviews(...args),
  listSkillDirectoryMembers: () => listSkillDirectoryMembers(),
}));

vi.mock("@/features/skills/components/skills-realtime", () => ({
  SkillsRealtime: () => null,
}));

// Marks where the tour would start; the real one needs a browser.
vi.mock("@/features/tour/components/product-tour", () => ({
  ProductTour: ({ tour, steps }: { tour: string; steps: { selector: string }[] }) => (
    <i data-test-tour={tour} data-test-steps={steps.length} />
  ),
}));

vi.mock("@/features/skills/actions", () => ({
  quickRateSkill: vi.fn(),
  saveSkillAssessment: vi.fn(),
  batchSaveSkillAssessments: vi.fn(),
  removeMemberSkill: vi.fn(),
  reviewMemberSkill: vi.fn(),
}));

const { default: SkillsPage } = await import("./page");

const MEMBER_ID = "5eed0000-0000-0000-0000-00000000b003";
const OTHER_ID = "5eed0000-0000-0000-0000-00000000b001";

const WORKSPACE_OK: Extract<SkillsWorkspaceData, { status: "ok" }> = {
  status: "ok",
  targetMember: {
    id: MEMBER_ID,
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
  profileSkills: [],
  catalogSkills: [],
  canEdit: true,
  canReview: false,
  isOwnProfile: true,
  pendingReviews: [],
};

describe("SkillsPage server component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("redirects unauthenticated user to /login", async () => {
    getCurrentUser.mockResolvedValueOnce(null);

    await expect(SkillsPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("redirect:/login");
  });

  it("redirects a member requesting another memberId back to /skills", async () => {
    getCurrentUser.mockResolvedValueOnce({
      id: "u-member",
      email: "member@example.com",
      role: "member",
      memberId: MEMBER_ID,
      toursSeen: [],
    });

    await expect(
      SkillsPage({ searchParams: Promise.resolve({ memberId: OTHER_ID }) }),
    ).rejects.toThrow("redirect:/skills");
  });

  it("renders unlinked empty state for a member without memberId", async () => {
    getCurrentUser.mockResolvedValueOnce({
      id: "u-1",
      email: "member@example.com",
      role: "member",
      memberId: null,
    });

    const jsx = await SkillsPage({ searchParams: Promise.resolve({}) });
    const html = renderToStaticMarkup(jsx);

    expect(html).toContain("My skills");
    expect(html).toContain("Your account is not linked to a member");
  });

  it("renders pending review queue and Members guidance for an unlinked admin without memberId", async () => {
    getCurrentUser.mockResolvedValueOnce({
      id: "u-admin",
      email: "admin@example.com",
      role: "admin",
      memberId: null,
    });
    listPendingSkillReviews.mockResolvedValueOnce([
      {
        id: "rev-1",
        memberId: MEMBER_ID,
        memberCode: "M003",
        memberName: "Le Minh Chau",
        teamName: "Team Cloud",
        skillId: "5eed0000-0000-0000-0000-00000000a213",
        skillCode: "SKL-BED-04",
        skillName: "System Architecture & Scalability Patterns",
        category: "backend",
        evidenceNote: "Async worker RFC",
        yearsOfExperience: 4,
        lastEvaluatedAt: "2026-11-15",
      },
    ]);

    const jsx = await SkillsPage({ searchParams: Promise.resolve({}) });
    const html = renderToStaticMarkup(jsx);

    expect(listPendingSkillReviews).toHaveBeenCalledWith(null);
    expect(html).toContain("Waiting for your review (1)");
    expect(html).toContain("System Architecture &amp; Scalability Patterns");
    expect(html).toContain("Choose a member in Members to view their skills");
    expect(html).toContain('href="/members"');
  });

  it("renders page header and workspace for linked member", async () => {
    getCurrentUser.mockResolvedValueOnce({
      id: "u-2",
      email: "member@example.com",
      role: "member",
      memberId: MEMBER_ID,
      toursSeen: [],
    });
    loadSkillsWorkspace.mockResolvedValueOnce(WORKSPACE_OK);

    const jsx = await SkillsPage({ searchParams: Promise.resolve({}) });
    const html = renderToStaticMarkup(jsx);

    expect(loadSkillsWorkspace).toHaveBeenCalledWith({
      viewer: { role: "member", memberId: MEMBER_ID },
      targetMemberId: null,
    });
    expect(html).toContain("My skills");
    expect(html).toContain("Rate each skill from 0 to 5 and attach evidence.");
    expect(html).toContain("Senior Software Engineer");
    expect(html).toContain("No skills rated yet");
    expect(html).toContain("Start rating skills");
  });

  it("renders member profile header for manager viewing ?memberId=...", async () => {
    getCurrentUser.mockResolvedValueOnce({
      id: "u-mgr",
      email: "manager@example.com",
      role: "manager",
      memberId: "5eed0000-0000-0000-0000-00000000b004",
      toursSeen: [],
    });
    loadSkillsWorkspace.mockResolvedValueOnce({
      ...WORKSPACE_OK,
      canEdit: false,
      canReview: true,
      isOwnProfile: false,
    });

    const jsx = await SkillsPage({ searchParams: Promise.resolve({ memberId: MEMBER_ID }) });
    const html = renderToStaticMarkup(jsx);

    expect(loadSkillsWorkspace).toHaveBeenCalledWith({
      viewer: { role: "manager", memberId: "5eed0000-0000-0000-0000-00000000b004" },
      targetMemberId: MEMBER_ID,
    });
    expect(html).toContain("Skills · Le Minh Chau");
    expect(html).toContain("Review ratings, certified skills, and Level 5 requests.");
    expect(html).toContain("Back to Members");
    // The tour teaches rating one's own skills, not reviewing someone else's.
    expect(html).not.toContain("data-test-tour");
    expect(html).not.toContain("Skills page tour");
  });

  it("starts the My skills tour on the first visit and offers a replay link", async () => {
    getCurrentUser.mockResolvedValueOnce({ id: "u-2", email: "member@example.com", role: "member", memberId: MEMBER_ID, toursSeen: [] });
    loadSkillsWorkspace.mockResolvedValueOnce(WORKSPACE_OK);

    const html = renderToStaticMarkup(await SkillsPage({ searchParams: Promise.resolve({}) }));

    expect(html).toContain('data-test-tour="my-skills"');
    // No skills rated yet: summary, level guide, rate, replay.
    expect(html).toContain('data-test-steps="4"');
    expect(html).toContain('href="/skills?tour=1"');
  });

  it("does not start a seen tour unless ?tour=1 asks for it", async () => {
    const seenUser = { id: "u-2", email: "member@example.com", role: "member", memberId: MEMBER_ID, toursSeen: ["my-skills"] };
    getCurrentUser.mockResolvedValueOnce(seenUser);
    loadSkillsWorkspace.mockResolvedValueOnce(WORKSPACE_OK);
    expect(renderToStaticMarkup(await SkillsPage({ searchParams: Promise.resolve({}) }))).not.toContain("data-test-tour");

    getCurrentUser.mockResolvedValueOnce(seenUser);
    loadSkillsWorkspace.mockResolvedValueOnce(WORKSPACE_OK);
    expect(renderToStaticMarkup(await SkillsPage({ searchParams: Promise.resolve({ tour: "1" }) }))).toContain('data-test-tour="my-skills"');
  });

  it("renders Member not found when workspace returns not_found", async () => {
    getCurrentUser.mockResolvedValueOnce({
      id: "u-mgr",
      email: "manager@example.com",
      role: "manager",
      memberId: "5eed0000-0000-0000-0000-00000000b004",
    });
    loadSkillsWorkspace.mockResolvedValueOnce({ status: "not_found" });

    const jsx = await SkillsPage({ searchParams: Promise.resolve({ memberId: OTHER_ID }) });
    const html = renderToStaticMarkup(jsx);

    expect(html).toContain("Member not found");
    expect(html).toContain("Back to Members");
  });

  it("treats empty ?memberId= query parameter as absent", async () => {
    getCurrentUser.mockResolvedValueOnce({
      id: "u-2",
      email: "member@example.com",
      role: "member",
      memberId: MEMBER_ID,
      toursSeen: [],
    });
    loadSkillsWorkspace.mockResolvedValueOnce(WORKSPACE_OK);

    const jsx = await SkillsPage({ searchParams: Promise.resolve({ memberId: "  " }) });
    const html = renderToStaticMarkup(jsx);

    expect(loadSkillsWorkspace).toHaveBeenCalledWith({
      viewer: { role: "member", memberId: MEMBER_ID },
      targetMemberId: null,
    });
    expect(html).toContain("My skills");
  });

  it("applies ?status=returned query param as initial status filter in SkillsView", async () => {
    getCurrentUser.mockResolvedValueOnce({
      id: "u-2",
      email: "member@example.com",
      role: "member",
      memberId: MEMBER_ID,
      toursSeen: ["my-skills"],
    });
    loadSkillsWorkspace.mockResolvedValueOnce({
      ...WORKSPACE_OK,
      catalogSkills: [
        {
          id: "s-returned",
          code: "SKL-CLD-01",
          name: "Kubernetes",
          category: "cloud",
          description: "Container orchestration",
          currentLevel: 5,
          isSaved: true,
          verification: "returned",
          reviewNote: "Need proof",
          yearsOfExperience: 3,
          lastEvaluatedAt: "2026-10-01",
        },
        {
          id: "s-certified",
          code: "SKL-BE-01",
          name: "TypeScript",
          category: "backend",
          description: "Typed JavaScript",
          currentLevel: 4,
          isSaved: true,
          verification: "certified",
          yearsOfExperience: 4,
          lastEvaluatedAt: "2026-10-01",
        },
      ],
    });

    const html = renderToStaticMarkup(await SkillsPage({ searchParams: Promise.resolve({ status: "returned" }) }));

    expect(html).toContain("Kubernetes");
    expect(html).not.toContain("TypeScript");
  });

  it("keys SkillsView by targetMember.id so switching members resets local view state (P1-4)", async () => {
    const viewer = { id: "u-mgr", email: "manager@example.com", role: "manager", memberId: "5eed0000-0000-0000-0000-00000000b004", toursSeen: [] };
    const findSkillsViewKey = (node: unknown): string | null => {
      if (!node || typeof node !== "object") return null;
      const el = node as { type?: { name?: string }; key?: string | null; props?: { children?: unknown } };
      if (el.type?.name === "SkillsView") return el.key ?? null;
      const children = el.props?.children;
      if (Array.isArray(children)) {
        for (const child of children) {
          const found = findSkillsViewKey(child);
          if (found !== null) return found;
        }
      } else if (children) {
        return findSkillsViewKey(children);
      }
      return null;
    };

    getCurrentUser.mockResolvedValueOnce(viewer);
    loadSkillsWorkspace.mockResolvedValueOnce(WORKSPACE_OK);
    const jsxA = await SkillsPage({ searchParams: Promise.resolve({ memberId: MEMBER_ID }) });

    getCurrentUser.mockResolvedValueOnce(viewer);
    loadSkillsWorkspace.mockResolvedValueOnce({
      ...WORKSPACE_OK,
      targetMember: { ...WORKSPACE_OK.targetMember, id: OTHER_ID, fullName: "Other Member" },
    });
    const jsxB = await SkillsPage({ searchParams: Promise.resolve({ memberId: OTHER_ID }) });

    expect(findSkillsViewKey(jsxA)).toBe(MEMBER_ID);
    expect(findSkillsViewKey(jsxB)).toBe(OTHER_ID);
    expect(findSkillsViewKey(jsxA)).not.toBe(findSkillsViewKey(jsxB));
  });

  it("renders SectionError with PageHeader when loadSkillsWorkspace throws (P1-6)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    getCurrentUser.mockResolvedValueOnce({
      id: "u-2",
      email: "member@example.com",
      role: "member",
      memberId: MEMBER_ID,
      toursSeen: [],
    });
    loadSkillsWorkspace.mockRejectedValueOnce(new Error("DB connection lost"));

    const html = renderToStaticMarkup(await SkillsPage({ searchParams: Promise.resolve({}) }));

    expect(html).toContain("My skills");
    expect(html).toContain('Could not load &quot;Skills&quot;');
  });
});
