import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
const getSession = vi.fn();
vi.mock("@/features/auth/queries", () => ({ getCurrentUser: () => getCurrentUser() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getSession } }) }));

import { forwardToBackend } from "@/lib/backend/forward";

const fetchMock = vi.fn();

describe("forwardToBackend", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    getCurrentUser.mockReset();
    getSession.mockReset();
    getCurrentUser.mockResolvedValue({ id: "u1", role: "admin" });
    getSession.mockResolvedValue({ data: { session: { access_token: "user-jwt" } } });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("does nothing when BACKEND_URL is unset, so the Next route keeps serving", async () => {
    vi.stubEnv("BACKEND_URL", "");
    expect(await forwardToBackend(new Request("http://fe/api/export/records?format=csv"))).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers 401 without calling the backend when there is no authoritative session", async () => {
    vi.stubEnv("BACKEND_URL", "http://api:3001");
    getCurrentUser.mockResolvedValue(null);
    const response = await forwardToBackend(new Request("http://fe/api/export/records?format=csv"));
    expect(response?.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards path, query and the user's token, and passes the download through", async () => {
    vi.stubEnv("BACKEND_URL", "http://api:3001/");
    fetchMock.mockResolvedValue(
      new Response("a,b", {
        status: 200,
        headers: { "Content-Type": "text/csv", "Content-Disposition": "attachment", "X-Internal": "x" },
      }),
    );
    const response = await forwardToBackend(
      new Request("http://fe/api/export/records?format=csv", { headers: { Cookie: "sb=secret" } }),
    );
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("http://api:3001/api/export/records?format=csv");
    const sent = new Headers(init.headers);
    expect(sent.get("authorization")).toBe("Bearer user-jwt");
    expect(sent.get("cookie")).toBeNull();
    expect(init.redirect).toBe("manual");
    expect(response?.status).toBe(200);
    expect(response?.headers.get("content-disposition")).toBe("attachment");
    expect(response?.headers.get("x-internal")).toBeNull();
    expect(await response?.text()).toBe("a,b");
  });

  it("passes an evidence redirect through instead of following it", async () => {
    vi.stubEnv("BACKEND_URL", "http://api:3001");
    fetchMock.mockResolvedValue(new Response(null, { status: 307, headers: { Location: "https://cdn/signed" } }));
    const response = await forwardToBackend(new Request("http://fe/api/records/1/evidence"));
    expect(response?.status).toBe(307);
    expect(response?.headers.get("location")).toBe("https://cdn/signed");
  });

  it("turns the backend error envelope into the { error } shape the UI reads", async () => {
    vi.stubEnv("BACKEND_URL", "http://api:3001");
    fetchMock.mockResolvedValue(
      Response.json({ ok: false, error: { code: "forbidden", message: "Only admins can import data." } }, { status: 403 }),
    );
    const response = await forwardToBackend(new Request("http://fe/api/import/parse", { method: "POST", body: "x" }));
    expect(response?.status).toBe(403);
    expect(await response?.json()).toEqual({ error: "Only admins can import data." });
  });

  it("passes a plain-text error through unchanged", async () => {
    vi.stubEnv("BACKEND_URL", "http://api:3001");
    fetchMock.mockResolvedValue(new Response("Bad gateway", { status: 503, headers: { "Content-Type": "text/plain" } }));
    const response = await forwardToBackend(new Request("http://fe/api/export/records?format=csv"));
    expect(response?.status).toBe(503);
    expect(await response?.text()).toBe("Bad gateway");
  });

  it("answers 502 when the backend cannot be reached", async () => {
    vi.stubEnv("BACKEND_URL", "http://api:3001");
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    const response = await forwardToBackend(new Request("http://fe/api/export/records?format=csv"));
    expect(response?.status).toBe(502);
  });

  it("refuses a BACKEND_URL that is not http(s) instead of calling it", async () => {
    vi.stubEnv("BACKEND_URL", "file:///etc/passwd");
    const response = await forwardToBackend(new Request("http://fe/api/export/records?format=csv"));
    expect(response?.status).toBe(500);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("cron: passes the caller's own Authorization through and skips the user session", async () => {
    vi.stubEnv("BACKEND_URL", "http://api:3001");
    fetchMock.mockResolvedValue(Response.json({ ok: true }));
    await forwardToBackend(
      new Request("http://fe/api/cron/expiry-alerts", { headers: { Authorization: "Bearer cron-secret" } }),
      { auth: "passthrough" },
    );
    expect(getCurrentUser).not.toHaveBeenCalled();
    expect(new Headers(fetchMock.mock.calls[0][1].headers).get("authorization")).toBe("Bearer cron-secret");
  });
});
