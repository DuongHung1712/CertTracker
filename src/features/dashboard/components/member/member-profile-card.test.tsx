// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MemberProfileCard } from "./member-profile-card";

afterEach(cleanup);

describe("MemberProfileCard", () => {
  it("does not render Focus area or Not available yet (HP1)", () => {
    render(<MemberProfileCard fullName="Lê Minh Châu" teamName="Team Cloud" careerRoleName="Engineer" yoeYears={3} />);
    expect(screen.queryByText(/Focus area/i)).toBeNull();
    expect(screen.queryByText(/Not available yet/i)).toBeNull();
  });

  it("shows friendly prompt and Complete profile link when role or YoE is missing, without 'not set' copy (HP8, E7)", () => {
    const cases = [
      { careerRoleName: null, yoeYears: null },
      { careerRoleName: null, yoeYears: 2 },
      { careerRoleName: "Engineer", yoeYears: null },
    ];
    for (const c of cases) {
      cleanup();
      render(<MemberProfileCard fullName="Lê Minh Châu" teamName="Team Cloud" {...c} />);
      expect(screen.getByText(/Add your role and experience/i)).toBeTruthy();
      const link = screen.getByRole("link", { name: "Complete profile →" });
      expect(link.getAttribute("href")).toBe("/profile");
      expect(screen.queryByText(/Role not set/i)).toBeNull();
      expect(screen.queryByText(/Experience not set/i)).toBeNull();
    }
  });

  it("hides the CTA when both role and YoE are present (E7)", () => {
    render(<MemberProfileCard fullName="Lê Minh Châu" teamName="Team Cloud" careerRoleName="Engineer" yoeYears={3} />);
    expect(screen.queryByRole("link", { name: /Complete profile/i })).toBeNull();
    expect(screen.getByText("Engineer · Team Cloud")).toBeTruthy();
    expect(screen.getByText("3 years of experience")).toBeTruthy();
  });

  it("treats yoeYears = 0 as present and does not show CTA (E8)", () => {
    render(<MemberProfileCard fullName="Lê Minh Châu" teamName="Team Cloud" careerRoleName="Engineer" yoeYears={0} />);
    expect(screen.queryByRole("link", { name: /Complete profile/i })).toBeNull();
    expect(screen.getByText(/of experience/)).toBeTruthy();
  });

  it("truncates very long names and handles null fields without printing undefined or null (X2)", () => {
    const longName = "Nguyễn Hoàng Minh Phương Thảo Linh Chi Anh Đức Khánh";
    const { container } = render(
      <MemberProfileCard fullName={longName} teamName={null} careerRoleName="Principal Architect" yoeYears={8} />,
    );
    const heading = screen.getByRole("heading", { name: longName });
    expect(heading.className).toContain("truncate");
    expect(heading.getAttribute("title")).toBe(longName);
    expect(screen.getByText("Principal Architect")).toBeTruthy();
    expect(screen.queryByText(/No team assigned/i)).toBeNull();
    expect(container.textContent).not.toMatch(/\b(undefined|null)\b/i);

    cleanup();
    const { container: allNull } = render(
      <MemberProfileCard fullName="Lê Minh Châu" teamName={null} careerRoleName={null} yoeYears={null} />,
    );
    expect(allNull.textContent).not.toMatch(/\b(undefined|null)\b/i);
  });
});
