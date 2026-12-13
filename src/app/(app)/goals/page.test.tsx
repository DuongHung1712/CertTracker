import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));

vi.mock("@/features/auth/queries", () => ({
  getCurrentUser: () => getCurrentUser(),
}));

const { default: GoalsPage, metadata } = await import("./page");

describe("GoalsPage server component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("exports Quarterly goals metadata", () => {
    expect(metadata).toEqual({ title: "Quarterly goals" });
  });

  it("redirects unauthenticated user to /login", async () => {
    getCurrentUser.mockResolvedValueOnce(null);

    await expect(GoalsPage()).rejects.toThrow("redirect:/login");
  });

  it("renders an EmptyState for an unlinked account instead of redirecting silently", async () => {
    getCurrentUser.mockResolvedValueOnce({
      id: "u-1",
      email: "admin@example.com",
      role: "admin",
      memberId: null,
    });

    const jsx = await GoalsPage();
    const html = renderToStaticMarkup(jsx);

    expect(html).toContain("Quarterly goals");
    expect(html).toContain("Your account is not linked to a member");
    expect(html).toContain("Ask your admin to link your account to a member so your goals show here.");
  });

  it("renders QuarterlyTargetCard for a linked member", async () => {
    getCurrentUser.mockResolvedValueOnce({
      id: "u-2",
      email: "member@example.com",
      role: "member",
      memberId: "m-123",
    });

    const jsx = await GoalsPage();
    const html = renderToStaticMarkup(jsx);

    expect(html).toContain("Quarterly goals");
    expect(html).not.toContain("Your account is not linked to a member");
  });
});
