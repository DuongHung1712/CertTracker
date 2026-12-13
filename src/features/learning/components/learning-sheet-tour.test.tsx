// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LearningSheet } from "@/features/learning/components/learning-sheet";
import type { LearningRow } from "@/features/learning/queries";
import { ToursSeenProvider } from "@/features/tour/components/tours-seen";
import type { TourStep } from "@/features/tour/steps";

vi.mock("@/features/learning/actions", () => ({ createLearningItem: vi.fn(), updateLearningItem: vi.fn(), deleteLearningItem: vi.fn(), proposeCourse: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

type TourProps = { tour: string; steps: TourStep[]; autoStart: boolean; keyboard?: boolean; onClose?: () => void };
let tourProps: TourProps | null = null;
vi.mock("@/features/tour/components/product-tour", () => ({
  ProductTour: (props: TourProps) => {
    tourProps = props;
    return null;
  },
}));

const M = "5eed0000-0000-0000-0000-00000000b001";
const COURSE = { id: "5eed0000-0000-0000-0000-00000000c001", label: "AWS SAA on Udemy", hint: "Udemy", catalogueStatus: "approved" as const };
const EXAM = { id: "5eed0000-0000-0000-0000-00000000e001", label: "AWS SAA" };

function renderSheet(seen: string[], props: Partial<Parameters<typeof LearningSheet>[0]> = {}) {
  return render(
    <ToursSeenProvider seen={seen}>
      <LearningSheet open onOpenChange={() => {}} editing={null} fixedMemberId={M} courses={[COURSE]} examOptions={[EXAM]} {...props} />
    </ToursSeenProvider>,
  );
}

const replayButton = () => screen.queryByRole("button", { name: "How to fill this form" });

beforeEach(() => {
  tourProps = null;
});
afterEach(cleanup);

describe("LearningSheet: Add learning tour", () => {
  it.each([
    ["own page", { fixedMemberId: M }],
    ["team page", { fixedMemberId: undefined, memberOptions: [{ id: M, label: "Jane" }] }],
  ])("starts on the first Add with every step pointing at a rendered field (%s)", (_label, props) => {
    renderSheet([], props);

    expect(tourProps).toMatchObject({ tour: "add-learning", autoStart: true, keyboard: false });
    for (const step of tourProps?.steps ?? []) {
      expect(step.selector).toBeDefined();
      if (step.selector) {
        expect(document.querySelector(step.selector), step.selector).not.toBeNull();
      }
    }
  });

  it("does not start once seen, and the (?) button replays it until it is closed", async () => {
    renderSheet(["add-learning"]);
    expect(tourProps).toBeNull();

    await userEvent.click(replayButton()!);
    expect(tourProps?.autoStart).toBe(true);

    const close = tourProps?.onClose;
    tourProps = null;
    act(() => close?.());
    expect(tourProps).toBeNull();
  });

  it("has no tour or (?) button when editing", () => {
    const editing = {
      id: "5eed0000-0000-0000-0000-0000000000a1", memberId: M, memberCode: "M001", memberName: "Jane", memberEmail: "an@x.vn", teamId: null, teamName: null,
      courseId: COURSE.id, courseName: COURSE.label, providerName: "Udemy", courseCatalogueStatus: "approved",
      targetCertificateId: null, targetCertificateName: null, status: "in_progress", progress: 30,
      plannedDate: null, finishedDate: null, notes: null, isSelfStudy: false,
    } satisfies LearningRow;
    renderSheet([], { editing });

    expect(tourProps).toBeNull();
    expect(replayButton()).toBeNull();
  });
});
