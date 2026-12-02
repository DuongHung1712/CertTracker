import { beforeEach, describe, expect, it, vi } from "vitest";

const MEMBER_ID = "5eed0000-0000-0000-0000-00000000b003";
const ROW_ID = "5eed0000-0000-0000-0000-000000001111";

let row: { member_id: string; evidence_path: string | null } | null = null;
const getSignedUrl = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row }) }) }) }),
  }),
}));
vi.mock("@/lib/storage/supabase-storage", () => ({ createSupabaseStorage: () => ({ getSignedUrl }) }));

const { GET } = await import("./route");
const call = (id: string) => GET(new Request("http://x"), { params: Promise.resolve({ id }) });

beforeEach(() => {
  row = null;
  getSignedUrl.mockReset().mockResolvedValue("https://storage.test/signed");
});

describe("GET /api/skills/[id]/evidence", () => {
  it("404s on a malformed id and on a row the user cannot see", async () => {
    expect((await call("nope")).status).toBe(404);
    expect((await call(ROW_ID)).status).toBe(404);
  });

  it("redirects to a short-lived signed URL for a key under the row's own folder", async () => {
    row = { member_id: MEMBER_ID, evidence_path: `${MEMBER_ID}/skills/${ROW_ID}/1700000000.pdf` };
    const res = await call(ROW_ID);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://storage.test/signed");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(getSignedUrl).toHaveBeenCalledWith(row.evidence_path, 60);
  });

  it("never signs a key that points outside the row's folder", async () => {
    row = { member_id: MEMBER_ID, evidence_path: "5eed0000-other/records/abc/1.pdf" };
    expect((await call(ROW_ID)).status).toBe(404);
    expect(getSignedUrl).not.toHaveBeenCalled();
  });
});
