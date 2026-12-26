import { afterEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn(async () => null);
vi.mock("@/features/auth/queries", () => ({ getCurrentUser: () => getCurrentUser() }));

import { POST } from "@/app/api/import/parse/route";

const post = (contentLength: string) =>
  POST(new Request("http://localhost/api/import/parse", { method: "POST", headers: { "content-length": contentLength } }));

describe("POST /api/import/parse", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("answers 413 for an oversized upload without forwarding it to the backend", async () => {
    vi.stubEnv("BACKEND_URL", "http://api:3001");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await post(String(20 * 1024 * 1024));
    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({ error: "The file is larger than 4 MB. Split it and import it in parts." });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("still asks for a session on a normal size", async () => {
    vi.stubEnv("BACKEND_URL", "");
    expect((await post("100")).status).toBe(401);
  });
});
