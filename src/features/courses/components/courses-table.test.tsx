// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { CoursesTable } from "@/features/courses/components/courses-table";

vi.mock("@/features/courses/actions", () => ({
  deleteCourse: vi.fn(),
  approveCourse: vi.fn(async () => ({ ok: true, data: null })),
  rejectCourse: vi.fn(async () => ({ ok: true, data: null })),
}));
vi.mock("@/features/courses/components/course-sheet", () => ({ CourseSheet: () => null }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const course = {
  id: "00000000-0000-0000-0000-0000000000c1", name: "My Coursera ML", providerId: null, providerName: "Coursera", preparesForId: null,
  preparesForName: null, grantsCertificateName: null, refundable: false, cost: null, costCurrency: null, estHours: null, url: null,
  refundConditions: null, catalogueStatus: "pending" as const,
};

afterEach(cleanup);

describe("CoursesTable proposals (decision #72)", () => {
  it("has no Prepares for column", () => {
    render(<CoursesTable courses={[{ ...course, catalogueStatus: "approved" }]} providers={[]} certTypes={[]} canManage />);
    expect(screen.queryByRole("columnheader", { name: /Prepares for/ })).toBeNull();
  });

  it("marks a proposed course and lets the admin approve it with its completion certificate", async () => {
    const { approveCourse } = await import("@/features/courses/actions");
    render(<CoursesTable courses={[course]} providers={[]} certTypes={[]} canManage />);
    expect(screen.getByText("Awaiting admin approval")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Actions for My Coursera ML" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Approve" }));
    await vi.waitFor(() => expect(approveCourse).toHaveBeenCalledWith({ id: course.id, grantsCompletion: true }));
  });

  it("asks for confirmation before calling rejectCourse (P1-8)", async () => {
    vi.clearAllMocks();
    const { rejectCourse } = await import("@/features/courses/actions");
    render(<CoursesTable courses={[course]} providers={[]} certTypes={[]} canManage />);
    await userEvent.click(screen.getByRole("button", { name: "Actions for My Coursera ML" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Reject" }));

    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Reject My Coursera ML?")).toBeTruthy();
    expect(rejectCourse).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole("button", { name: "Reject" }));
    await vi.waitFor(() => expect(rejectCourse).toHaveBeenCalledWith({ id: course.id }));
    expect(toast.success).toHaveBeenCalledWith("Rejected My Coursera ML");
    await vi.waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("offers All statuses / Awaiting admin approval / Approved / Rejected and filters Rejected rows (P1-9)", async () => {
    const courses = [
      { ...course, id: "00000000-0000-0000-0000-0000000000c1", name: "Pending Course", catalogueStatus: "pending" as const },
      { ...course, id: "00000000-0000-0000-0000-0000000000c2", name: "Approved Course", catalogueStatus: "approved" as const },
      { ...course, id: "00000000-0000-0000-0000-0000000000c3", name: "Rejected Course", catalogueStatus: "rejected" as const },
    ];
    render(<CoursesTable courses={courses} providers={[]} certTypes={[]} canManage />);

    const statusTrigger = document.getElementById("catalogue-course-status-filter") as HTMLElement;
    await userEvent.click(statusTrigger);
    const options = await screen.findAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual([
      "All statuses",
      "Awaiting admin approval",
      "Approved",
      "Rejected",
    ]);

    await userEvent.click(screen.getByRole("option", { name: "Rejected" }));
    expect(screen.getByText("Rejected Course")).toBeTruthy();
    expect(screen.queryByText("Pending Course")).toBeNull();
    expect(screen.queryByText("Approved Course")).toBeNull();
  });
});
