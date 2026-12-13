import { beforeEach, describe, expect, it, vi } from "vitest";

const MEMBER_ID = "5eed0000-0000-0000-0000-00000000b001";
const OTHER_MEMBER_ID = "5eed0000-0000-0000-0000-00000000b002";
const RECORD_ID = "5eed0000-0000-0000-0000-00000000c001";
const OTHER_RECORD_ID = "5eed0000-0000-0000-0000-00000000c002";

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

describe("GET /api/records/[id]/evidence", () => {
  it("redirects with 307 to a signed URL for a path under ${member}/${id}/ (H5)", async () => {
    row = { member_id: MEMBER_ID, evidence_path: `${MEMBER_ID}/${RECORD_ID}/123.pdf` };
    const res = await call(RECORD_ID);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://storage.test/signed");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(getSignedUrl).toHaveBeenCalledWith(row.evidence_path, 60);
  });

  it("returns 404 without signing when evidence_path points to another member's folder (X1)", async () => {
    row = { member_id: MEMBER_ID, evidence_path: `${OTHER_MEMBER_ID}/${OTHER_RECORD_ID}/1.pdf` };
    expect((await call(RECORD_ID)).status).toBe(404);
    expect(getSignedUrl).not.toHaveBeenCalled();
  });

  it("returns 404 without signing when evidence_path has the same member_id but another recordId (X2)", async () => {
    row = { member_id: MEMBER_ID, evidence_path: `${MEMBER_ID}/${OTHER_RECORD_ID}/1.pdf` };
    expect((await call(RECORD_ID)).status).toBe(404);
    expect(getSignedUrl).not.toHaveBeenCalled();
  });

  it("returns 404 on a non-UUID id, a record hidden by RLS, or null evidence_path (X3)", async () => {
    expect((await call("not-a-uuid")).status).toBe(404);
    expect((await call(RECORD_ID)).status).toBe(404);
    row = { member_id: MEMBER_ID, evidence_path: null };
    expect((await call(RECORD_ID)).status).toBe(404);
    expect(getSignedUrl).not.toHaveBeenCalled();
  });
});
