// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { doneRecord } from "@/features/records/__fixtures__/record-row";
import { MemberDashboardView } from "./member-dashboard-view";

vi.mock("@/features/records/actions", () => ({
  createRecord: vi.fn(),
  updateRecord: vi.fn(),
  deleteRecord: vi.fn(),
  uploadEvidence: vi.fn(),
  removeEvidence: vi.fn(),
}));
vi.mock("@/features/learning/actions", () => ({
  createLearningItem: vi.fn(),
  updateLearningItem: vi.fn(),
  deleteLearningItem: vi.fn(),
  updateLearningProgress: vi.fn(),
  proposeCourse: vi.fn(),
}));
vi.mock("@/features/records/components/records-realtime", () => ({ RecordsRealtime: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

afterEach(cleanup);

function renderDashboard(overrides: Partial<Parameters<typeof MemberDashboardView>[0]> = {}) {
  return render(
    <MemberDashboardView
      fullName="Lê Minh Châu"
      teamName="Team Cloud"
      careerRoleName="Engineer"
      yoeYears={3}
      memberId="m1"
      records={[]}
      journey={[]}
      courses={[]}
      examOptions={[]}
      certificateOptions={[]}
      subtitle="Good morning, Châu"
      {...overrides}
    />,
  );
}

describe("MemberDashboardView layout, badges, and error handling", () => {
  it("renders sections in order without Focus area or Coming soon and with Add certificate as sole solid primary CTA (H1, H7)", () => {
    const { container } = renderDashboard();
    expect(screen.queryByText(/Focus area/i)).toBeNull();
    expect(screen.queryByText(/Coming soon/i)).toBeNull();

    const sections = [...container.querySelectorAll("section[aria-label]")].map((s) => s.getAttribute("aria-label"));
    expect(sections).toEqual(["Member profile", "Overview", "Learning now", "My certificates"]);
    expect(screen.queryByRole("region", { name: "My skills" })).toBeNull();

    const addBtn = screen.getByRole("button", { name: "Add certificate" });
    expect(addBtn).toBeTruthy();

    const askBtn = screen.getByRole("button", { name: "Ask about certificates" });
    const askClasses = askBtn.className.split(/\s+/);
    expect(askClasses).not.toContain("bg-primary");
    expect(askClasses).toContain("bg-accent");
  });

  it("shows no Valid badge when KPI Valid = 0 and only pending certificates exist (E4)", () => {
    const pending = doneRecord(120, { id: "p1", certificateName: "Pending Cert", approval: "waiting" });
    renderDashboard({ records: [pending] });
    const certRegion = screen.getByRole("region", { name: "My certificates" });
    expect(within(certRegion).getByText("Waiting for approval")).toBeTruthy();
    expect(within(certRegion).queryByText("Valid")).toBeNull();
  });

  it("omits the My skills card from the member dashboard even if skillsError is passed", () => {
    renderDashboard({ skillsError: "Failed to load skills" });
    expect(screen.queryByText('Could not load "My skills"')).toBeNull();
    expect(screen.queryByRole("region", { name: "My skills" })).toBeNull();
  });

  it("renders SectionError for Overview and My certificates and hides Add certificate when recordsError is set (ER2)", () => {
    renderDashboard({ recordsError: "Failed to load records" });
    expect(screen.getByText('Could not load "Overview"')).toBeTruthy();
    expect(screen.getByText('Could not load "My certificates"')).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add certificate" })).toBeNull();
  });

  it("renders SectionError for Learning now when learningError is set (ER3)", () => {
    renderDashboard({ learningError: "Failed to load learning" });
    expect(screen.getByText('Could not load "Learning now"')).toBeTruthy();
  });

  it("reserves bottom clearance (pb-24) for the copilot FAB and gives 'See waiting items' >=24px target classes (TC-06, TC-08)", () => {
    const pending = doneRecord(120, { id: "p1", certificateName: "Pending Cert", approval: "waiting" });
    const { container } = renderDashboard({ records: [pending] });
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className.split(/\s+/)).toContain("pb-24");

    const waitingLink = screen.getByRole("link", { name: "See waiting items" });
    expect(waitingLink.className).toContain("min-h-6");
    expect(waitingLink.className).toContain("min-w-6");
  });
});
