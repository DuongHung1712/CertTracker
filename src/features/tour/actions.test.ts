import { beforeEach, describe, expect, it, vi } from "vitest";
import { completeTour } from "@/features/tour/actions";

const rpc = vi.fn();
const revalidatePath = vi.fn();

vi.mock("next/cache", () => ({ revalidatePath: (path: string, type?: string) => revalidatePath(path, type) }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ rpc }),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe("completeTour", () => {
  it.each(["dashboard", "my-learning", "add-certificate", "add-learning", "my-skills"])(
    "marks %s seen and refreshes the app layout that hands out the seen list",
    async (tour) => {
      rpc.mockResolvedValue({ error: null });

      const result = await completeTour(tour);

      expect(rpc).toHaveBeenCalledWith("mark_tour_seen", { p_tour: tour });
      expect(result).toEqual({ ok: true, data: null });
      // Cached pages still hold the old list; Back or a reopened form must not replay the tour.
      expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
    },
  );

  it("rejects an unknown tour id without calling the RPC", async () => {
    const result = await completeTour("nope");

    expect(result).toEqual({ ok: false, error: "Unknown tour." });
    expect(rpc).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("returns err when the RPC returns an error", async () => {
    rpc.mockResolvedValue({ error: { message: "boom" } });

    const result = await completeTour("my-learning");

    expect(result).toEqual({ ok: false, error: "Could not save the tour status." });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
