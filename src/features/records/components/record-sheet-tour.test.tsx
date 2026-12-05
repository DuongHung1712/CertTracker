// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeRecord } from "@/features/records/__fixtures__/record-row";
import { RecordSheet } from "@/features/records/components/record-sheet";
import { ToursSeenProvider } from "@/features/tour/components/tours-seen";
import type { TourStep } from "@/features/tour/steps";

vi.mock("@/features/records/actions", () => ({ createRecord: vi.fn(), updateRecord: vi.fn(), uploadEvidence: vi.fn(), removeEvidence: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

type TourProps = { tour: string; steps: TourStep[]; autoStart: boolean; keyboard?: boolean; startDelayMs?: number; onClose?: () => void };
let tourProps: TourProps | null = null;
vi.mock("@/features/tour/components/product-tour", () => ({
  ProductTour: (props: TourProps) => {
    tourProps = props;
    return null;
  },
}));

const base = {
  open: true,
  onOpenChange: () => {},
  memberOptions: [],
  certificateOptions: [{ id: "e1", label: "AWS Associate", kind: "exam" as const, grantingCourse: null }],
  showCompanyFields: false,
  fixedMemberId: "m1",
};

function renderSheet(seen: string[], props: Partial<Parameters<typeof RecordSheet>[0]> = {}) {
  return render(
    <ToursSeenProvider seen={seen}>
      <RecordSheet {...base} editing={null} {...props} />
    </ToursSeenProvider>,
  );
}

const replayButton = () => screen.queryByRole("button", { name: "How to fill this form" });

beforeEach(() => {
  tourProps = null;
});
afterEach(cleanup);

describe("RecordSheet: Add certificate tour", () => {
  it.each([false, true])("starts on the first Add, inside the sheet, with every step pointing at a rendered field (AI %s)", (ai) => {
    renderSheet([], { aiReaderEnabled: ai });

    expect(tourProps).toMatchObject({ tour: "add-certificate", autoStart: true, keyboard: false });
    expect(tourProps?.startDelayMs).toBeGreaterThan(0);
    for (const step of tourProps?.steps ?? []) {
      expect(step.selector).toBeDefined();
      if (step.selector) {
        expect(document.querySelector(step.selector), step.selector).not.toBeNull();
      }
    }
    expect(tourProps?.steps.some((step) => step.selector === '[data-tour="record-ai"]')).toBe(ai);
  });

  it("does not start once seen, and the (?) button replays it until it is closed", async () => {
    renderSheet(["add-certificate"]);
    expect(tourProps).toBeNull();

    await userEvent.click(replayButton()!);
    expect(tourProps?.autoStart).toBe(true);

    const close = tourProps?.onClose;
    tourProps = null;
    act(() => close?.());
    expect(tourProps).toBeNull();
  });

  it("has no tour or (?) button when editing a saved certificate", () => {
    renderSheet([], { editing: makeRecord() });

    expect(tourProps).toBeNull();
    expect(replayButton()).toBeNull();
  });
});
