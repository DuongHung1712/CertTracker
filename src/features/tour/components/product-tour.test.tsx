// @vitest-environment jsdom
import { StrictMode } from "react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductTour } from "@/features/tour/components/product-tour";
import type { TourStep } from "@/features/tour/steps";

type MockDriverConfig = {
  steps?: Array<{ element?: string; popover?: { title?: string; description?: string } }>;
  animate?: boolean;
  disableActiveInteraction?: boolean;
  allowKeyboardControl?: boolean;
  onDestroyed?: () => void;
  onPopoverRender?: (
    popover: { title: HTMLElement; footerButtons: HTMLElement },
    opts: { driver: { destroy: () => void; isLastStep: () => boolean } },
  ) => void;
};

function renderPopover(isLastStep: boolean): HTMLElement {
  const footerButtons = document.createElement("div");
  capturedConfig?.onPopoverRender?.(
    { title: document.createElement("header"), footerButtons },
    { driver: { destroy, isLastStep: () => isLastStep } },
  );
  return footerButtons;
}

const drive = vi.fn();
const destroy = vi.fn();
let capturedConfig: MockDriverConfig | undefined;
const driverMock = vi.fn((config: MockDriverConfig) => {
  capturedConfig = config;
  return { drive, destroy };
});

vi.mock("driver.js", () => ({
  driver: (config: MockDriverConfig) => driverMock(config),
}));
vi.mock("driver.js/dist/driver.css", () => ({}));

const completeTour = vi.fn();
vi.mock("@/features/tour/actions", () => ({
  completeTour: (tour: string) => completeTour(tour),
}));

const replace = vi.fn();
let mockSearch = "";
let mockPathname = "/me";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => mockPathname,
  useSearchParams: () => new URLSearchParams(mockSearch),
}));

const SAMPLE_STEPS: TourStep[] = [
  { selector: "#main-content", title: "Step 1", description: "Visible target" },
  { selector: '[data-tour="hidden-target"]', title: "Step 2", description: "Hidden target" },
  { selector: '[data-tour="missing-target"]', title: "Step 3", description: "Missing target" },
];

function setupMatchMedia(reducedMotion = false) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: reducedMotion && query === "(prefers-reduced-motion: reduce)",
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

function makeVisible(el: HTMLElement) {
  el.getClientRects = () =>
    ({
      length: 1,
      item: () => ({ top: 0, left: 0, width: 100, height: 40 }) as DOMRect,
      [Symbol.iterator]: function* () {
        yield { top: 0, left: 0, width: 100, height: 40 } as DOMRect;
      },
    }) as unknown as DOMRectList;
}

describe("ProductTour", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedConfig = undefined;
    mockSearch = "";
    mockPathname = "/me";
    completeTour.mockResolvedValue({ ok: true, data: null });
    setupMatchMedia(false);
    document.body.innerHTML = "";
  });

  afterEach(() => {
    cleanup();
    document.body.innerHTML = "";
  });

  it("does not initialize driver when autoStart is false", () => {
    render(<ProductTour tour="my-learning" steps={SAMPLE_STEPS} autoStart={false} />);
    expect(driverMock).not.toHaveBeenCalled();
    expect(drive).not.toHaveBeenCalled();
  });

  it("starts once with element for visible targets and omits element for missing or hidden targets", () => {
    const main = document.createElement("main");
    main.id = "main-content";
    makeVisible(main);
    document.body.appendChild(main);

    const hiddenTarget = document.createElement("div");
    hiddenTarget.setAttribute("data-tour", "hidden-target");
    // In jsdom, getClientRects() is empty by default, simulating a hidden target.
    document.body.appendChild(hiddenTarget);

    render(<ProductTour tour="my-learning" steps={SAMPLE_STEPS} autoStart={true} />);

    expect(driverMock).toHaveBeenCalledTimes(1);
    expect(drive).toHaveBeenCalledTimes(1);

    const steps = capturedConfig?.steps ?? [];
    expect(steps[0]).toMatchObject({ element: "#main-content" });
    // Target in DOM but not visible -> centred step (no element key).
    expect("element" in (steps[1] ?? {})).toBe(false);
    // Target not in DOM at all -> centred step (no element key).
    expect("element" in (steps[2] ?? {})).toBe(false);
  });

  it("calls completeTour with its tour id and strips ?tour=1 on the current pathname on destroy", () => {
    mockPathname = "/me";
    mockSearch = "tour=1";
    render(<ProductTour tour="my-learning" steps={SAMPLE_STEPS} autoStart={true} />);

    capturedConfig?.onDestroyed?.();

    expect(completeTour).toHaveBeenCalledTimes(1);
    expect(completeTour).toHaveBeenCalledWith("my-learning");
    expect(replace).toHaveBeenCalledWith("/me", { scroll: false });
  });

  it("does not throw or restart when completeTour returns an error", async () => {
    completeTour.mockResolvedValue({ ok: false, error: "offline" });
    render(<ProductTour tour="dashboard" steps={SAMPLE_STEPS} autoStart={true} />);

    expect(() => capturedConfig?.onDestroyed?.()).not.toThrow();
    await Promise.resolve();
    expect(drive).toHaveBeenCalledTimes(1);
  });

  it("starts only once under React StrictMode", () => {
    render(
      <StrictMode>
        <ProductTour tour="my-learning" steps={SAMPLE_STEPS} autoStart={true} />
      </StrictMode>,
    );

    expect(drive).toHaveBeenCalledTimes(1);
  });

  it("blocks clicks on the highlighted element so the tour cannot be left half-way", () => {
    render(<ProductTour tour="my-learning" steps={SAMPLE_STEPS} autoStart={true} />);

    expect(capturedConfig?.disableActiveInteraction).toBe(true);
  });

  it("destroys the running tour on unmount even after a re-render with new props", () => {
    vi.useFakeTimers();
    try {
      const { rerender, unmount } = render(<ProductTour tour="my-learning" steps={SAMPLE_STEPS} autoStart={true} />);
      // A realtime refresh hands the page a new (equal) steps array while the tour runs.
      rerender(<ProductTour tour="my-learning" steps={[...SAMPLE_STEPS]} autoStart={true} />);
      vi.runAllTimers();
      expect(destroy).not.toHaveBeenCalled();
      expect(drive).toHaveBeenCalledTimes(1);

      unmount();
      vi.runAllTimers();
      expect(destroy).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops only ?tour=1 on close and keeps the other query params", () => {
    mockSearch = "tab=learning&tour=1";
    render(<ProductTour tour="my-learning" steps={SAMPLE_STEPS} autoStart={true} />);

    capturedConfig?.onDestroyed?.();

    expect(replace).toHaveBeenCalledWith("/me?tab=learning", { scroll: false });
  });

  it("offers Skip tour on every step but the last, where Done already ends it", () => {
    render(<ProductTour tour="my-learning" steps={SAMPLE_STEPS} autoStart={true} />);

    const middle = renderPopover(false);
    expect(middle.querySelector(".driver-popover-skip-btn")?.textContent).toBe("Skip tour");
    (middle.querySelector(".driver-popover-skip-btn") as HTMLButtonElement).click();
    expect(destroy).toHaveBeenCalledTimes(1);

    expect(renderPopover(true).querySelector(".driver-popover-skip-btn")).toBeNull();
  });

  it("turns keyboard control off when asked (Esc would also close a surrounding sheet)", () => {
    render(<ProductTour tour="add-certificate" steps={SAMPLE_STEPS} autoStart={true} keyboard={false} />);
    expect(capturedConfig?.allowKeyboardControl).toBe(false);
  });

  it("keeps keyboard control on by default", () => {
    render(<ProductTour tour="my-learning" steps={SAMPLE_STEPS} autoStart={true} />);
    expect(capturedConfig?.allowKeyboardControl).toBe(true);
  });

  it("waits startDelayMs before reading targets and starting, so an opening sheet has settled", () => {
    vi.useFakeTimers();
    try {
      render(<ProductTour tour="add-certificate" steps={SAMPLE_STEPS} autoStart={true} startDelayMs={300} />);
      expect(drive).not.toHaveBeenCalled();

      const main = document.createElement("main");
      main.id = "main-content";
      makeVisible(main);
      document.body.appendChild(main);
      vi.advanceTimersByTime(300);

      expect(drive).toHaveBeenCalledTimes(1);
      expect(capturedConfig?.steps?.[0]).toMatchObject({ element: "#main-content" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("never starts a delayed tour whose host unmounted first", () => {
    vi.useFakeTimers();
    try {
      const { unmount } = render(
        <StrictMode>
          <ProductTour tour="add-certificate" steps={SAMPLE_STEPS} autoStart={true} startDelayMs={300} />
        </StrictMode>,
      );
      unmount();
      vi.advanceTimersByTime(1000);
      expect(drive).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("starts a delayed tour once under StrictMode", () => {
    vi.useFakeTimers();
    try {
      render(
        <StrictMode>
          <ProductTour tour="add-certificate" steps={SAMPLE_STEPS} autoStart={true} startDelayMs={300} />
        </StrictMode>,
      );
      vi.advanceTimersByTime(300);
      expect(drive).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("calls onClose when the user ends the tour", () => {
    const onClose = vi.fn();
    render(<ProductTour tour="add-certificate" steps={SAMPLE_STEPS} autoStart={true} onClose={onClose} />);
    capturedConfig?.onDestroyed?.();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("does not call onClose or save when its host unmounts mid-tour", () => {
    vi.useFakeTimers();
    try {
      const onClose = vi.fn();
      const { unmount } = render(
        <ProductTour tour="add-certificate" steps={SAMPLE_STEPS} autoStart={true} onClose={onClose} />,
      );
      unmount();
      vi.runAllTimers();
      // driver.js fires onDestroyed from the destroy() the unmount triggered.
      capturedConfig?.onDestroyed?.();
      expect(onClose).not.toHaveBeenCalled();
      expect(completeTour).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("disables animation when prefers-reduced-motion is enabled", () => {
    setupMatchMedia(true);
    render(<ProductTour tour="my-learning" steps={SAMPLE_STEPS} autoStart={true} />);

    expect(capturedConfig?.animate).toBe(false);
  });
});
