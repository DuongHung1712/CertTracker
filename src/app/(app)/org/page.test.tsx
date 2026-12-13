import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
const listDcs = vi.fn();
const listPrograms = vi.fn();
const listTeams = vi.fn();
const listManagerCandidates = vi.fn();
const listAllScopeManagerIds = vi.fn();

const programSectionProps = vi.fn();
const teamSectionProps = vi.fn();

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));

vi.mock("@/features/auth/queries", () => ({
  getCurrentUser: () => getCurrentUser(),
}));

vi.mock("@/features/organizations/queries", () => ({
  listDcs: () => listDcs(),
  listPrograms: () => listPrograms(),
  listTeams: () => listTeams(),
  listManagerCandidates: () => listManagerCandidates(),
  listAllScopeManagerIds: () => listAllScopeManagerIds(),
}));

vi.mock("@/features/organizations/components/dc-section", () => ({
  DcSection: () => <div data-testid="dc-section">DCs loaded</div>,
}));

vi.mock("@/features/organizations/components/program-section", () => ({
  ProgramSection: (props: unknown) => {
    programSectionProps(props);
    return <div data-testid="program-section">Programs loaded</div>;
  },
}));

vi.mock("@/features/organizations/components/team-section", () => ({
  TeamSection: (props: unknown) => {
    teamSectionProps(props);
    return <div data-testid="team-section">Teams loaded</div>;
  },
}));

const { default: OrgPage, metadata } = await import("./page");

describe("OrgPage server component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCurrentUser.mockResolvedValue({
      id: "admin-1",
      email: "admin@example.com",
      role: "admin",
      memberId: null,
    });
    listDcs.mockResolvedValue([{ id: "dc-1", name: "DC North" }]);
    listPrograms.mockResolvedValue([
      { id: "prog-1", name: "Program A", dcId: "dc-1", dcName: "DC North" },
      { id: "prog-2", name: "Program B", dcId: "dc-1", dcName: "DC North" },
    ]);
    listTeams.mockResolvedValue([
      { id: "team-1", name: "Team One", programId: "prog-1", programName: "Program A" },
      { id: "team-2", name: "Team Two", programId: "prog-2", programName: "Program B" },
    ]);
    listManagerCandidates.mockResolvedValue([
      { userId: "mgr-1", fullName: "Alex Manager", email: "alex@example.com" },
    ]);
    listAllScopeManagerIds.mockResolvedValue({
      programManagers: new Map([["prog-1", ["mgr-1"]]]),
      teamManagers: new Map([["team-2", ["mgr-1"]]]),
    });
  });

  it("exports Organisation metadata", () => {
    expect(metadata).toEqual({ title: "Organisation" });
  });

  it("redirects non-admin users to /dashboard", async () => {
    getCurrentUser.mockResolvedValueOnce({
      id: "mgr-1",
      email: "mgr@example.com",
      role: "manager",
      memberId: "m-1",
    });

    await expect(OrgPage()).rejects.toThrow("redirect:/dashboard");
  });

  it("loads all manager scopes in a single batched query and wires managerIds to Programs and Teams", async () => {
    const jsx = await OrgPage();
    const html = renderToStaticMarkup(jsx);

    expect(listAllScopeManagerIds).toHaveBeenCalledTimes(1);
    expect(html).toContain("DCs loaded");
    expect(html).toContain("Programs loaded");
    expect(html).toContain("Teams loaded");

    expect(programSectionProps).toHaveBeenCalledWith(
      expect.objectContaining({
        programs: [
          expect.objectContaining({ id: "prog-1", managerIds: ["mgr-1"] }),
          expect.objectContaining({ id: "prog-2", managerIds: [] }),
        ],
      }),
    );
    expect(teamSectionProps).toHaveBeenCalledWith(
      expect.objectContaining({
        teams: [
          expect.objectContaining({ id: "team-1", managerIds: [] }),
          expect.objectContaining({ id: "team-2", managerIds: ["mgr-1"] }),
        ],
      }),
    );
  });

  it("renders SectionError for Programs and Teams when listAllScopeManagerIds fails", async () => {
    listAllScopeManagerIds.mockRejectedValueOnce(new Error("db timeout"));

    const jsx = await OrgPage();
    const html = renderToStaticMarkup(jsx);

    expect(html).toContain("DCs loaded");
    expect(html).toContain('Could not load &quot;Programs&quot;');
    expect(html).toContain('Could not load &quot;Teams&quot;');
    expect(programSectionProps).not.toHaveBeenCalled();
    expect(teamSectionProps).not.toHaveBeenCalled();
  });

  it("keeps Programs rendered when only listTeams fails", async () => {
    listTeams.mockRejectedValueOnce(new Error("teams query failed"));

    const jsx = await OrgPage();
    const html = renderToStaticMarkup(jsx);

    expect(html).toContain("DCs loaded");
    expect(html).toContain("Programs loaded");
    expect(html).toContain('Could not load &quot;Teams&quot;');
    expect(programSectionProps).toHaveBeenCalledTimes(1);
    expect(teamSectionProps).not.toHaveBeenCalled();
  });
});
