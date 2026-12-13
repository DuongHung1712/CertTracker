import { describe, expect, it } from "vitest";
import { dynamic, GET } from "@/app/api/health/route";

describe("GET /api/health", () => {
  it("forces dynamic rendering", () => {
    expect(dynamic).toBe("force-dynamic");
  });

  it("returns 200 JSON { ok: true } with Cache-Control: no-store", async () => {
    const response = GET();

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Content-Type")).toContain("application/json");
    expect(await response.json()).toEqual({ ok: true });
  });
});
