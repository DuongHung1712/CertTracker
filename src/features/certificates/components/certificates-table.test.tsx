// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CertificatesTable } from "@/features/certificates/components/certificates-table";
import type { CertificateRow } from "@/features/certificates/queries";

vi.mock("@/features/certificates/actions", () => ({
  approveCertificate: vi.fn(async () => ({ ok: true, data: null })),
  rejectCertificate: vi.fn(async () => ({ ok: true, data: null })),
  deleteCertificate: vi.fn(async () => ({ ok: true, data: null })),
}));
vi.mock("@/features/certificates/components/certificate-sheet", () => ({ CertificateSheet: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const examCert: CertificateRow = {
  id: "00000000-0000-0000-0000-0000000000e1",
  name: "AWS SAA",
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
  catalogueStatus: "approved",
};

const completionCert: CertificateRow = {
  ...examCert,
  id: "00000000-0000-0000-0000-0000000000e2",
  name: "Docker Fundamentals",
  kind: "completion",
  validityMonths: null,
  courseId: "k1",
  courseName: "Docker 101",
};

afterEach(cleanup);

describe("CertificatesTable course column (decision #72)", () => {
  it("never shows 'Prepared by:' for exams and keeps 'Granted by:' for course certificates (E5)", () => {
    render(
      <CertificatesTable
        certificates={[examCert, completionCert]}
        certTypes={[{ id: "t1", name: "Cloud" }]}
        providers={[{ id: "p1", name: "AWS" }]}
        courses={[]}
        hasCourses
        canManage={false}
      />,
    );

    expect(screen.queryByText(/Prepared by:/i)).toBeNull();
    expect(screen.getByText("Granted by: Docker 101")).toBeTruthy();
  });
});
