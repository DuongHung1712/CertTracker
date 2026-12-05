import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TourStep } from "@/features/tour/steps";

const getCurrentUser = vi.fn();
const isAiReaderEnabled = vi.fn<() => Promise<boolean>>();
const productTourSpy = vi.fn();

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("redirect");
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    throw new Error("no request scope in this test");
  },
}));
vi.mock("@/features/auth/queries", () => ({ getCurrentUser: () => getCurrentUser() }));
vi.mock("@/features/records/ai-flag", () => ({ isAiReaderEnabled: () => isAiReaderEnabled() }));
vi.mock("@/features/records/queries", () => ({
  listRecords: vi.fn(async () => []),
  listCertificateOptions: vi.fn(async () => []),
}));
vi.mock("@/features/learning/queries", () => ({
  listLearningItems: vi.fn(async () => []),
  listCourseOptions: vi.fn(async () => []),
}));
vi.mock("@/features/courses/queries", () => ({
  listProviders: vi.fn(async () => []),
}));
vi.mock("@/features/records/components/records-realtime", () => ({ RecordsRealtime: () => null }));
vi.mock("@/features/records/components/records-table", () => ({ RecordsTable: () => null }));
vi.mock("@/features/learning/components/learning-table", () => ({ LearningTable: () => null }));
vi.mock("@/features/learning/components/learning-tabs", () => ({ LearningTabs: () => null }));
vi.mock("@/features/tour/components/product-tour", () => ({
  ProductTour: (props: { tour: string; steps: TourStep[]; autoStart: boolean }) => {
    productTourSpy(props);
    return null;
  },
}));

const { default: MePage } = await import("./page");

type MeSearchParams = {
  view?: string | string[];
  tab?: string | string[];
  status?: string | string[];
  approval?: string | string[];
  tour?: string | string[];
};

async function renderMePage(searchParams: MeSearchParams = {}): Promise<string> {
  return renderToStaticMarkup(await MePage({ searchParams: Promise.resolve(searchParams) }));
}

beforeEach(() => {
  vi.clearAllMocks();
  isAiReaderEnabled.mockResolvedValue(false);
  getCurrentUser.mockResolvedValue({
    id: "u1",
    email: "member@certtracker.test",
    role: "member",
    memberId: "m1",
    toursSeen: [],
  });
});

describe("MePage product tour", () => {
  it("passes tour='my-learning', autoStart=true, and 4 steps when AI reader is off and tour is unseen", async () => {
    await renderMePage();

    expect(productTourSpy).toHaveBeenCalledTimes(1);
    const props = productTourSpy.mock.calls[0]?.[0] as {
      tour: string;
      steps: TourStep[];
      autoStart: boolean;
    };
    expect(props.tour).toBe("my-learning");
    expect(props.autoStart).toBe(true);
    expect(props.steps).toHaveLength(4);
  });

  it("passes 5 steps when AI reader is enabled", async () => {
    isAiReaderEnabled.mockResolvedValue(true);
    await renderMePage();

    const props = productTourSpy.mock.calls[0]?.[0] as { steps: TourStep[] };
    expect(props.steps).toHaveLength(5);
  });

  it("still includes the add-certificate selector when opened on ?tab=learning so missing-target fallback applies", async () => {
    await renderMePage({ tab: "learning" });

    const props = productTourSpy.mock.calls[0]?.[0] as { steps: TourStep[] };
    expect(props.steps.some((step) => step.selector === '[data-tour="add-certificate"]')).toBe(true);
  });

  it("passes autoStart=false when my-learning is in toursSeen, and true with ?tour=1", async () => {
    getCurrentUser.mockResolvedValue({
      id: "u1",
      email: "member@certtracker.test",
      role: "member",
      memberId: "m1",
      toursSeen: ["my-learning"],
    });

    await renderMePage();
    expect(productTourSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ tour: "my-learning", autoStart: false }),
    );

    await renderMePage({ tour: "1" });
    expect(productTourSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ tour: "my-learning", autoStart: true }),
    );
  });

  it("renders a header replay link to /me?tour=1 and Export menu trigger for linked members", async () => {
    const html = await renderMePage();

    expect(html).toContain("How to add a certificate");
    expect(html).toContain('href="/me?tour=1"');
    expect(html).toContain('data-tour="my-learning-tour"');
    expect(html).toContain(">Export<");
    expect(html).not.toContain("Export CSV");
  });

  it("does not render Export for admin or manager roles", async () => {
    getCurrentUser.mockResolvedValue({
      id: "u3",
      email: "manager@certtracker.test",
      role: "manager",
      memberId: "m3",
      toursSeen: ["my-learning"],
    });

    const html = await renderMePage();
    expect(html).not.toContain(">Export<");
  });

  it("does not render ProductTour or the replay link when the user has no linked member", async () => {
    getCurrentUser.mockResolvedValue({
      id: "u2",
      email: "admin@certtracker.test",
      role: "admin",
      memberId: null,
      toursSeen: [],
    });

    const html = await renderMePage();

    expect(productTourSpy).not.toHaveBeenCalled();
    expect(html).not.toContain("How to add a certificate");
    expect(html).not.toContain("/me?tour=1");
  });
});
