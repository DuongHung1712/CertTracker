import { beforeEach, describe, expect, it, vi } from "vitest";
import { completeOnboarding } from "@/features/tour/actions";

const rpc = vi.fn();
const revalidatePath = vi.fn();

vi.mock("next/cache", () => ({ revalidatePath: (path: string) => revalidatePath(path) }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc }),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("completeOnboarding", () => {
  it("calls complete_onboarding RPC and returns ok(null)", async () => {
    rpc.mockResolvedValue({ error: null });

    const result = await completeOnboarding();

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("complete_onboarding");
    expect(result).toEqual({ ok: true, data: null });
    // Drops the cached dashboard (autoStart=true) so Back does not replay the tour.
    expect(revalidatePath).toHaveBeenCalledWith("/dashboard");
  });

  it("returns err when the RPC returns an error", async () => {
    rpc.mockResolvedValue({ error: { message: "boom" } });

    const result = await completeOnboarding();

    expect(result).toEqual({ ok: false, error: "Could not save the tour status." });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
