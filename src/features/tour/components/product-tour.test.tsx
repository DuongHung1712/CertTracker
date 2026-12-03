// @vitest-environment jsdom
import { StrictMode } from "react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProductTour } from "@/features/tour/components/product-tour";

type MockDriverConfig = {
  steps?: Array<{ element?: string; popover?: { title?: string; description?: string } }>;
  animate?: boolean;
  disableActiveInteraction?: boolean;
  onDestroyed?: () => void;
};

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

const completeOnboarding = vi.fn();
vi.mock("@/features/tour/actions", () => ({
  completeOnboarding: () => completeOnboarding(),
}));

const replace = vi.fn();
let mockSearch = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => new URLSearchParams(mockSearch),
}));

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
    completeOnboarding.mockResolvedValue({ ok: true, data: null });
    setupMatchMedia(false);
    document.body.innerHTML = "";
  });

  afterEach(() => {
    cleanup();
    document.body.innerHTML = "";
  });

  it("does not initialize driver when autoStart is false", () => {
    render(<ProductTour role="member" hasMember={true} autoStart={false} />);
    expect(driverMock).not.toHaveBeenCalled();
    expect(drive).not.toHaveBeenCalled();
  });

  it("starts once with element for visible targets and omits element for missing or hidden targets", () => {
    const main = document.createElement("main");
    main.id = "main-content";
    makeVisible(main);
    document.body.appendChild(main);

    const hiddenNav = document.createElement("a");
    hiddenNav.setAttribute("data-tour", "nav-/me");
    // In jsdom, getClientRects() is empty by default, simulating a closed mobile sidebar.
    document.body.appendChild(hiddenNav);

    render(<ProductTour role="member" hasMember={true} autoStart={true} />);

    expect(driverMock).toHaveBeenCalledTimes(1);
    expect(drive).toHaveBeenCalledTimes(1);

    const steps = capturedConfig?.steps ?? [];
    expect(steps[0]).toMatchObject({ element: "#main-content" });
    // Target in DOM but not visible -> centred step (no element key).
    expect("element" in (steps[1] ?? {})).toBe(false);
    // Target not in DOM at all -> centred step (no element key).
    expect("element" in (steps[2] ?? {})).toBe(false);
  });

  it("calls completeOnboarding once and strips ?tour=1 on destroy", () => {
    mockSearch = "tour=1";
    render(<ProductTour role="member" hasMember={true} autoStart={true} />);

    capturedConfig?.onDestroyed?.();

    expect(completeOnboarding).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith("/dashboard", { scroll: false });
  });

  it("does not throw or restart when completeOnboarding returns an error", async () => {
    completeOnboarding.mockResolvedValue({ ok: false, error: "offline" });
    render(<ProductTour role="member" hasMember={true} autoStart={true} />);

    expect(() => capturedConfig?.onDestroyed?.()).not.toThrow();
    await Promise.resolve();
    expect(drive).toHaveBeenCalledTimes(1);
  });

  it("starts only once under React StrictMode", () => {
    render(
      <StrictMode>
        <ProductTour role="member" hasMember={true} autoStart={true} />
      </StrictMode>,
    );

    expect(drive).toHaveBeenCalledTimes(1);
  });

  it("blocks clicks on the highlighted element so the tour cannot be left half-way", () => {
    render(<ProductTour role="member" hasMember={true} autoStart={true} />);

    expect(capturedConfig?.disableActiveInteraction).toBe(true);
  });

  it("disables animation when prefers-reduced-motion is enabled", () => {
    setupMatchMedia(true);
    render(<ProductTour role="member" hasMember={true} autoStart={true} />);

    expect(capturedConfig?.animate).toBe(false);
  });
});
