import { beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import type { CertificateRow } from "@/features/certificates/queries";

const getCurrentUser = vi.fn();
const listCertificates = vi.fn();
const listCourses = vi.fn();

vi.mock("@/features/auth/queries", () => ({ getCurrentUser: () => getCurrentUser() }));
vi.mock("@/features/certificates/queries", () => ({ listCertificates: () => listCertificates() }));
vi.mock("@/features/courses/queries", () => ({ listCourses: () => listCourses() }));

import { GET } from "@/app/api/export/catalogue/route";

const call = (format = "csv") => GET(new Request(`http://localhost/api/export/catalogue?format=${format}`));

const makeCert = (id: string, name: string, catalogueStatus: "approved" | "pending" | "rejected"): CertificateRow => ({
  id,
  name,
  kind: "exam",
  certTypeId: "t1",
  certTypeName: "Cloud",
  providerId: "p1",
  providerName: "AWS",
  level: "Associate",
  validityMonths: 36,
  url: null,
  courseId: null,
  courseName: null,
  catalogueStatus,
});

const makeCourse = (id: string, name: string, catalogueStatus: "approved" | "pending" | "rejected") => ({
  id,
  name,
  providerId: "p1",
  providerName: "AWS",
  preparesForId: null,
  preparesForName: null,
  grantsCertificateName: null,
  refundable: false,
  cost: null,
  costCurrency: null,
  estHours: null,
  url: null,
  refundConditions: null,
  catalogueStatus,
});

describe("GET /api/export/catalogue", () => {
  beforeEach(() => {
    getCurrentUser.mockReset();
    listCertificates.mockReset().mockResolvedValue([]);
    listCourses.mockReset().mockResolvedValue([]);
  });

  it("refuses a bad format, anonymous visitors and non-admins (X4)", async () => {
    expect((await call("pdf")).status).toBe(400);
    getCurrentUser.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
    getCurrentUser.mockResolvedValue({ id: "u", role: "manager" });
    expect((await call()).status).toBe(403);
    getCurrentUser.mockResolvedValue({ id: "u", role: "member" });
    expect((await call("xlsx")).status).toBe(403);
  });

  it("exports only approved certificates and courses in CSV and XLSX (H3)", async () => {
    getCurrentUser.mockResolvedValue({ id: "u", role: "admin" });
    listCertificates.mockResolvedValue([
      makeCert("c1", "Approved Cert", "approved"),
      makeCert("c2", "Pending Cert", "pending"),
      makeCert("c3", "Rejected Cert", "rejected"),
    ]);
    listCourses.mockResolvedValue([
      makeCourse("k1", "Approved Course", "approved"),
      makeCourse("k2", "Pending Course", "pending"),
      makeCourse("k3", "Rejected Course", "rejected"),
    ]);

    const csvRes = await call("csv");
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    const csv = await csvRes.text();
    expect(csv).toContain("Approved Cert");
    expect(csv).not.toContain("Pending Cert");
    expect(csv).not.toContain("Rejected Cert");

    const xlsxRes = await call("xlsx");
    expect(xlsxRes.status).toBe(200);
    const book = XLSX.read(new Uint8Array(await xlsxRes.arrayBuffer()), { type: "array" });
    const certRows = XLSX.utils.sheet_to_json<string[]>(book.Sheets.Certificates, { header: 1 });
    const courseRows = XLSX.utils.sheet_to_json<string[]>(book.Sheets.Courses, { header: 1 });
    expect(certRows).toHaveLength(2);
    expect(certRows[1][0]).toBe("Approved Cert");
    expect(courseRows).toHaveLength(2);
    expect(courseRows[1][0]).toBe("Approved Course");
  });

  it("returns headers only with status 200 when catalogue is empty or has only pending items (E4)", async () => {
    getCurrentUser.mockResolvedValue({ id: "u", role: "admin" });
    listCertificates.mockResolvedValue([makeCert("c2", "Pending Cert", "pending")]);
    listCourses.mockResolvedValue([makeCourse("k2", "Pending Course", "pending")]);

    const csvRes = await call("csv");
    expect(csvRes.status).toBe(200);
    const lines = (await csvRes.text()).trim().split(/\r?\n/);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("Granting course");

    const xlsxRes = await call("xlsx");
    expect(xlsxRes.status).toBe(200);
    const book = XLSX.read(new Uint8Array(await xlsxRes.arrayBuffer()), { type: "array" });
    expect(XLSX.utils.sheet_to_json(book.Sheets.Certificates, { header: 1 })).toHaveLength(1);
    expect(XLSX.utils.sheet_to_json(book.Sheets.Courses, { header: 1 })).toHaveLength(1);
  });

  it("returns 500 when listCertificates throws (X5)", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    getCurrentUser.mockResolvedValue({ id: "u", role: "admin" });
    listCertificates.mockRejectedValueOnce(new Error("db down"));

    const res = await call("csv");
    expect(res.status).toBe(500);
    errorSpy.mockRestore();
  });
});
