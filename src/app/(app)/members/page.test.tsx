import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
const listMembers = vi.fn(async () => []);
const listTeamOptionsForCurrentUser = vi.fn(async () => []);
const listCareerRoles = vi.fn(async () => []);
const listMemberScopes = vi.fn(async () => new Map());
const listPendingSkillReviewCounts = vi.fn<(viewerMemberId: string | null) => Promise<Map<string, number>>>(
  async () => new Map<string, number>(),
);

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));

vi.mock("@/features/auth/queries", () => ({
  getCurrentUser: () => getCurrentUser(),
}));

vi.mock("@/features/members/queries", () => ({
  listMembers: () => listMembers(),
  listTeamOptionsForCurrentUser: () => listTeamOptionsForCurrentUser(),
  listMemberScopes: () => listMemberScopes(),
}));

vi.mock("@/features/career/queries", () => ({
  listCareerRoles: () => listCareerRoles(),
}));

vi.mock("@/features/skills/queries", () => ({
  listPendingSkillReviewCounts: (viewerMemberId: string | null) => listPendingSkillReviewCounts(viewerMemberId),
}));

vi.mock("@/features/members/components/import-members-dialog", () => ({
  ImportMembersDialog: () => null,
}));

vi.mock("@/features/members/components/members-table", () => ({
  MembersTable: () => <div data-testid="members-table" />,
}));

const { default: MembersPage } = await import("./page");

const ADMIN_MEMBER_ID = "5eed0000-0000-0000-0000-00000000b0aa";
const MANAGER_MEMBER_ID = "5eed0000-0000-0000-0000-00000000b099";

describe("MembersPage server component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("passes null to listPendingSkillReviewCounts for a linked admin so their own L5 badge is shown (H2)", async () => {
    getCurrentUser.mockResolvedValueOnce({
      id: "u-admin",
      email: "admin@example.com",
      role: "admin",
      memberId: ADMIN_MEMBER_ID,
    });

    const html = renderToStaticMarkup(await MembersPage({ searchParams: Promise.resolve({}) }));

    expect(listPendingSkillReviewCounts).toHaveBeenCalledWith(null);
    expect(html).toContain("Members");
  });

  it("passes the manager's memberId to listPendingSkillReviewCounts so they do not see their own L5 badge", async () => {
    getCurrentUser.mockResolvedValueOnce({
      id: "u-mgr",
      email: "manager@example.com",
      role: "manager",
      memberId: MANAGER_MEMBER_ID,
    });

    await MembersPage({ searchParams: Promise.resolve({}) });

    expect(listPendingSkillReviewCounts).toHaveBeenCalledWith(MANAGER_MEMBER_ID);
  });

  it("redirects members to /me", async () => {
    getCurrentUser.mockResolvedValueOnce({
      id: "u-member",
      email: "member@example.com",
      role: "member",
      memberId: "5eed0000-0000-0000-0000-00000000b001",
    });

    await expect(MembersPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("redirect:/me");
  });
});
