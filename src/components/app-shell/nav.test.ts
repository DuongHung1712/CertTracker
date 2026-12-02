import { describe, expect, it } from "vitest";
import { isActivePath, labelForPath, navForUser } from "@/components/app-shell/nav";

const hrefs = (role: "admin" | "manager" | "member", hasMember: boolean) =>
  navForUser(role, hasMember).map((item) => item.href);

describe("navForUser (docs/design-system.md §4.5)", () => {
  it("gives admins everything; 'My learning' and 'Quarterly goals' only when linked, and 'Skill reviews' when unlinked", () => {
    expect(hrefs("admin", false)).toEqual([
      "/dashboard",
      "/skills",
      "/members",
      "/records",
      "/data-quality",
      "/courses",
      "/org",
      "/import",
      "/settings",
    ]);
    expect(navForUser("admin", false).find((item) => item.href === "/skills")?.label).toBe("Skill reviews");
    expect(navForUser("manager", false).find((item) => item.href === "/skills")?.label).toBe("Skill reviews");
    expect(hrefs("member", false)).not.toContain("/skills");
    expect(hrefs("admin", true)).toContain("/me");
    expect(navForUser("admin", true).find((item) => item.href === "/skills")?.label).toBe("My skills");
    expect(hrefs("admin", true)).toContain("/goals");
  });

  it("gives managers team views but no org, import or settings", () => {
    expect(hrefs("manager", true)).toEqual([
      "/dashboard",
      "/me",
      "/skills",
      "/goals",
      "/members",
      "/records",
      "/data-quality",
      "/courses",
    ]);
  });

  it("gives members only their own views and the catalogue", () => {
    expect(hrefs("member", true)).toEqual(["/dashboard", "/me", "/skills", "/goals", "/courses"]);
  });
});

describe("isActivePath", () => {
  it("matches the item and its sub-pages only", () => {
    expect(isActivePath("/members", "/members")).toBe(true);
    expect(isActivePath("/members/42", "/members")).toBe(true);
    expect(isActivePath("/members-archive", "/members")).toBe(false);
  });
});

describe("labelForPath", () => {
  it("names the current section", () => {
    expect(labelForPath("/members/42")).toBe("Members");
    expect(labelForPath("/data-quality")).toBe("Data quality");
    // [copy] The /records route is called "Team learning" in the UI (the route itself does not change).
    expect(labelForPath("/records")).toBe("Team learning");
    expect(labelForPath("/profile")).toBe("Profile");
    expect(labelForPath("/skills")).toBe("My skills");
    expect(labelForPath("/skills", { role: "admin", hasMember: false })).toBe("Skill reviews");
    expect(labelForPath("/skills", { role: "manager", hasMember: false })).toBe("Skill reviews");
    expect(labelForPath("/skills", { role: "admin", hasMember: false, viewingOtherMember: true })).toBe("Member skills");
    expect(labelForPath("/goals")).toBe("Quarterly goals");
    expect(labelForPath("/unknown")).toBe("CertTracker");
  });
});
