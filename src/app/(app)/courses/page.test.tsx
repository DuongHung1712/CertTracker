// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
const listCertificates = vi.fn();

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("@/features/auth/queries", () => ({ getCurrentUser: () => getCurrentUser() }));
vi.mock("@/features/certificates/queries", () => ({ listCertificates: () => listCertificates() }));
vi.mock("@/features/courses/queries", () => ({
  listCertTypes: vi.fn(async () => []),
  listCourses: vi.fn(async () => []),
  listProviders: vi.fn(async () => []),
}));
vi.mock("@/features/certificates/components/certificates-table", () => ({ CertificatesTable: () => <div>CertificatesTable</div> }));
vi.mock("@/features/courses/components/courses-table", () => ({ CoursesTable: () => <div>CoursesTable</div> }));
vi.mock("@/features/courses/components/cert-type-section", () => ({ CertTypeSection: () => <div>CertTypeSection</div> }));
vi.mock("@/features/courses/components/provider-section", () => ({ ProviderSection: () => <div>ProviderSection</div> }));

const { default: CataloguePage } = await import("./page");

beforeEach(() => {
  vi.clearAllMocks();
  listCertificates.mockResolvedValue([{ id: "c-1", name: "AWS SAA" }]);
});
afterEach(cleanup);

describe("CataloguePage export menu (TC-03)", () => {
  it("renders Export menu pointing to /api/export/catalogue?format=csv and ?format=xlsx for admins", async () => {
    getCurrentUser.mockResolvedValueOnce({ id: "u-admin", email: "admin@example.com", role: "admin", memberId: null });

    const jsx = await CataloguePage({ searchParams: Promise.resolve({}) });
    render(jsx);

    await userEvent.click(screen.getByRole("button", { name: "Export" }));
    const csvItem = await screen.findByRole("menuitem", { name: "Export CSV" });
    const xlsxItem = await screen.findByRole("menuitem", { name: "Export Excel" });
    expect(csvItem.getAttribute("href")).toBe("/api/export/catalogue?format=csv");
    expect(xlsxItem.getAttribute("href")).toBe("/api/export/catalogue?format=xlsx");
  });

  it("disables Export when the catalogue is empty", async () => {
    getCurrentUser.mockResolvedValueOnce({ id: "u-admin", email: "admin@example.com", role: "admin", memberId: null });
    listCertificates.mockResolvedValueOnce([]);

    render(await CataloguePage({ searchParams: Promise.resolve({}) }));

    expect(screen.getByRole("button", { name: "Export" })).toHaveProperty("disabled", true);
  });
});
