import { beforeEach, describe, expect, it, vi } from "vitest";
import { listAllScopeManagerIds } from "@/features/organizations/queries";

const selectMock = vi.fn();
const fromMock = vi.fn(() => ({ select: selectMock }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: fromMock,
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("listAllScopeManagerIds", () => {
  it("queries manager_scopes once and groups user_ids by program_id and team_id", async () => {
    selectMock.mockResolvedValue({
      data: [
        { user_id: "mgr-1", program_id: "prog-a", team_id: null },
        { user_id: "mgr-2", program_id: "prog-a", team_id: null },
        { user_id: "mgr-3", program_id: "prog-b", team_id: null },
        { user_id: "mgr-1", program_id: null, team_id: "team-1" },
        { user_id: "mgr-4", program_id: null, team_id: "team-2" },
        { user_id: "mgr-2", program_id: null, team_id: "team-1" },
      ],
      error: null,
    });

    const result = await listAllScopeManagerIds();

    expect(fromMock).toHaveBeenCalledTimes(1);
    expect(fromMock).toHaveBeenCalledWith("manager_scopes");
    expect(selectMock).toHaveBeenCalledWith("user_id, program_id, team_id");
    expect(result.programManagers.get("prog-a")).toEqual(["mgr-1", "mgr-2"]);
    expect(result.programManagers.get("prog-b")).toEqual(["mgr-3"]);
    expect(result.teamManagers.get("team-1")).toEqual(["mgr-1", "mgr-2"]);
    expect(result.teamManagers.get("team-2")).toEqual(["mgr-4"]);
  });

  it("throws when Supabase returns an error", async () => {
    selectMock.mockResolvedValue({
      data: null,
      error: { message: "permission denied" },
    });

    await expect(listAllScopeManagerIds()).rejects.toThrow("permission denied");
  });

  it("returns empty maps when manager_scopes has no scoped rows", async () => {
    selectMock.mockResolvedValue({
      data: [{ user_id: "mgr-orphan", program_id: null, team_id: null }],
      error: null,
    });

    const result = await listAllScopeManagerIds();

    expect(fromMock).toHaveBeenCalledTimes(1);
    expect(result.programManagers.size).toBe(0);
    expect(result.teamManagers.size).toBe(0);
  });
});
