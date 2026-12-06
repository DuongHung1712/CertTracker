// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { rejectCertificate } from "@/features/certificates/actions";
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

describe("CertificatesTable reject confirmation (P1-8)", () => {
  const pendingCert: CertificateRow = {
    ...examCert,
    id: "00000000-0000-0000-0000-0000000000e3",
    name: "Proposed AWS Cert",
    catalogueStatus: "pending",
  };

  it("opens confirmation dialog on Reject without calling rejectCertificate, then rejects and toasts on confirm", async () => {
    vi.clearAllMocks();
    vi.mocked(rejectCertificate).mockResolvedValueOnce({ ok: true, data: null });
    render(
      <CertificatesTable
        certificates={[pendingCert]}
        certTypes={[{ id: "t1", name: "Cloud" }]}
        providers={[{ id: "p1", name: "AWS" }]}
        courses={[]}
        hasCourses
        canManage
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: "Actions for Proposed AWS Cert" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Reject" }));

    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Reject Proposed AWS Cert?")).toBeTruthy();
    expect(rejectCertificate).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole("button", { name: "Reject" }));
    await vi.waitFor(() => expect(rejectCertificate).toHaveBeenCalledTimes(1));
    expect(rejectCertificate).toHaveBeenCalledWith({ id: pendingCert.id });
    expect(toast.success).toHaveBeenCalledWith("Rejected Proposed AWS Cert");
    await vi.waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("shows toast.error and closes dialog without toast.success when rejectCertificate fails", async () => {
    vi.clearAllMocks();
    vi.mocked(rejectCertificate).mockResolvedValueOnce({ ok: false, error: "Only an admin can reject." });
    render(
      <CertificatesTable
        certificates={[pendingCert]}
        certTypes={[{ id: "t1", name: "Cloud" }]}
        providers={[{ id: "p1", name: "AWS" }]}
        courses={[]}
        hasCourses
        canManage
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: "Actions for Proposed AWS Cert" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Reject" }));
    const dialog = await screen.findByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Reject" }));

    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith("Only an admin can reject.", { duration: Infinity }));
    expect(toast.success).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("offers All statuses / Awaiting admin approval / Approved / Rejected and filters Rejected rows (P1-9)", async () => {
    const rejectedCert: CertificateRow = {
      ...examCert,
      id: "00000000-0000-0000-0000-0000000000e4",
      name: "Rejected AWS Cert",
      catalogueStatus: "rejected",
    };
    render(
      <CertificatesTable
        certificates={[examCert, pendingCert, rejectedCert]}
        certTypes={[{ id: "t1", name: "Cloud" }]}
        providers={[{ id: "p1", name: "AWS" }]}
        courses={[]}
        hasCourses
        canManage
      />,
    );

    const statusTrigger = document.getElementById("catalogue-cert-status-filter") as HTMLElement;
    await userEvent.click(statusTrigger);
    const options = await screen.findAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual([
      "All statuses",
      "Awaiting admin approval",
      "Approved",
      "Rejected",
    ]);

    await userEvent.click(screen.getByRole("option", { name: "Rejected" }));
    expect(screen.getByText("Rejected AWS Cert")).toBeTruthy();
    expect(screen.queryByText("AWS SAA")).toBeNull();
    expect(screen.queryByText("Proposed AWS Cert")).toBeNull();
  });
});
