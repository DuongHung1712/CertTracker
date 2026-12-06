import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteRecords } from "@/features/records/actions";

const MEMBER_ID = "5eed0000-0000-0000-0000-00000000b001";
const OTHER_MEMBER_ID = "5eed0000-0000-0000-0000-00000000b002";
const ID_A = "5eed0000-0000-0000-0000-00000000c001";
const ID_B = "5eed0000-0000-0000-0000-00000000c002";
const ID_C = "5eed0000-0000-0000-0000-00000000c003";
const VALID_PATH_A = `${MEMBER_ID}/${ID_A}/1700000000.pdf`;
const inFilter = vi.fn();
const remove = vi.fn(async () => ({ error: null }));
let result: { data: unknown[] | null; error: { code: string; message: string } | null };

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => ({
      delete: () => ({
        in: (...args: unknown[]) => {
          inFilter(...args);
          return { select: async () => result };
        },
      }),
    }),
    storage: { from: () => ({ remove }) },
  }),
}));

beforeEach(() => {
  inFilter.mockClear();
  remove.mockClear();
  result = {
    data: [
      { id: ID_A, member_id: MEMBER_ID, evidence_path: VALID_PATH_A },
      { id: ID_B, member_id: MEMBER_ID, evidence_path: null },
    ],
    error: null,
  };
});

describe("deleteRecords", () => {
  it("deletes the ids, removes only valid own evidence files and reports how many rows went", async () => {
    expect(await deleteRecords({ ids: [ID_A, ID_B] })).toEqual({ ok: true, data: { count: 2 } });
    expect(inFilter).toHaveBeenCalledWith("id", [ID_A, ID_B]);
    expect(remove).toHaveBeenCalledWith([VALID_PATH_A]);
  });

  it("filters out foreign paths and nulls during bulk delete and skips remove when none are valid (E6)", async () => {
    result = {
      data: [
        { id: ID_A, member_id: MEMBER_ID, evidence_path: VALID_PATH_A },
        { id: ID_B, member_id: MEMBER_ID, evidence_path: `${OTHER_MEMBER_ID}/${ID_B}/1.pdf` },
        { id: ID_C, member_id: MEMBER_ID, evidence_path: null },
      ],
      error: null,
    };
    expect(await deleteRecords({ ids: [ID_A, ID_B, ID_C] })).toEqual({ ok: true, data: { count: 3 } });
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith([VALID_PATH_A]);

    remove.mockClear();
    result = {
      data: [
        { id: ID_B, member_id: MEMBER_ID, evidence_path: `${OTHER_MEMBER_ID}/${ID_B}/1.pdf` },
        { id: ID_C, member_id: MEMBER_ID, evidence_path: null },
      ],
      error: null,
    };
    expect(await deleteRecords({ ids: [ID_B, ID_C] })).toEqual({ ok: true, data: { count: 2 } });
    expect(remove).not.toHaveBeenCalled();
  });

  it("rejects an empty list, a bad id, repeated ids and an oversized list before touching the database", async () => {
    const distinct = (n: number) => Array.from({ length: n }, (_, i) => `5eed0000-0000-0000-0000-${String(i).padStart(12, "0")}`);
    for (const ids of [[], ["nope"], [ID_A, ID_A], distinct(101)]) {
      expect(await deleteRecords({ ids })).toEqual({ ok: false, error: "Invalid data" });
    }
    expect(inFilter).not.toHaveBeenCalled();
  });

  it("accepts 100 distinct ids", async () => {
    expect((await deleteRecords({ ids: Array.from({ length: 100 }, (_, i) => `5eed0000-0000-0000-0000-${String(i).padStart(12, "0")}`) })).ok).toBe(true);
  });

  it("fails when RLS leaves nothing to delete", async () => {
    result = { data: [], error: null };
    expect((await deleteRecords({ ids: [ID_A] })).ok).toBe(false);
  });
});
