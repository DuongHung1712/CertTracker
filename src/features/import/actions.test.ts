import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
const revalidatePath = vi.fn();

vi.mock("next/cache", () => ({ revalidatePath: (path: string) => revalidatePath(path) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ rpc }) }));

import { commitImport } from "@/features/import/actions";

const BATCH_ID = "5eed0000-0000-0000-0000-00000000d001";

beforeEach(() => {
  rpc.mockReset();
  revalidatePath.mockReset();
});

describe("commitImport revalidation (TC-14)", () => {
  it("revalidates /dashboard and /data-quality alongside the other affected routes", async () => {
    rpc.mockResolvedValueOnce({
      data: { created: 1, updated: 0, skipped: 0, newMembers: 1, newCourses: 0 },
      error: null,
    });

    const result = await commitImport({ batchId: BATCH_ID });
    expect(result.ok).toBe(true);
    const paths = revalidatePath.mock.calls.map(([path]) => path);
    expect(paths).toContain("/dashboard");
    expect(paths).toContain("/data-quality");
  });
});
