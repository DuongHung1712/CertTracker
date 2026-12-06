import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BreakdownRow, DashboardKpis, RankingRow } from "@/features/dashboard/schema";

// Renders the real DashboardPage (admin path) with its data sources stubbed, so the page's own
// "SectionError / chart error vs content" decisions are what is under test (review issue #3).
const getCurrentUser = vi.fn();
const getDashboardKpis = vi.fn<() => Promise<DashboardKpis>>();
const getBreakdown = vi.fn<(dimension: string, limit?: number) => Promise<BreakdownRow[]>>();
const getRanking = vi.fn<() => Promise<RankingRow[]>>();

vi.mock("server-only", () => ({}));
vi.mock("@/features/records/ai-flag", () => ({ isAiReaderEnabled: vi.fn(async () => false) }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(() => {
    throw new Error("redirect");
  }),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));
const productTourSpy = vi.fn();

// Any query this test does not mock reaches the Supabase client: it must fail at once (as outside a
// request) and not try the network, or the page waits for it until the test times out.
vi.mock("@/features/tour/components/product-tour", () => ({
  ProductTour: (props: { tour: string; steps: unknown[]; autoStart: boolean }) => {
    productTourSpy(props);
    return null;
  },
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    throw new Error("no request scope in this test");
  },
}));
vi.mock("@/features/auth/queries", () => ({ getCurrentUser: () => getCurrentUser() }));
vi.mock("@/features/dashboard/queries", () => ({
  getDashboardKpis: () => getDashboardKpis(),
  getBreakdown: (dimension: string, limit?: number) => getBreakdown(dimension, limit),
  getRanking: () => getRanking(),
}));
vi.mock("@/features/records/components/records-realtime", () => ({ RecordsRealtime: () => null }));
const listMembersMock = vi.fn(async () => []);
const listTeamOptionsMock = vi.fn(async () => [{ id: "t1", name: "Team Zephyr" }]);
vi.mock("@/features/members/queries", () => ({
  listMembers: () => listMembersMock(),
  listTeamOptionsForCurrentUser: () => listTeamOptionsMock(),
}));
vi.mock("@/features/career/queries", () => ({ getMemberCareer: vi.fn(async () => ({})) }));
vi.mock("@/features/records/queries", () => ({
  listRecords: vi.fn(async () => []),
  listCertificateOptions: vi.fn(async () => []),
  listStudyCourses: vi.fn(async () => []),
}));
vi.mock("@/features/learning/queries", () => ({ listLearningItems: vi.fn(async () => []), listCourseOptions: vi.fn(async () => []) }));
vi.mock("@/features/skills/queries", () => ({ loadMemberSkillSummary: vi.fn(async () => undefined) }));
// The member view pulls in server actions; the admin path never renders it.
vi.mock("@/features/dashboard/components/member/member-dashboard-view", () => ({
  MemberDashboardView: () => null,
}));

const { default: DashboardPage } = await import("./page");

const KPIS: DashboardKpis = {
  totalMembers: 7,
  totalRecords: 4400,
  doneRecords: 30,
  // 5 exams plus 4,321 completions in progress: the second figure is the one the tests look for.
  inProgressRecords: 4326,
  notStartedRecords: 2,
  activeCerts: 10,
  expiring60Certs: 4,
  expiringSoonCerts: 3,
  expiredCerts: 6,
  noExpiryCerts: 7,
  completionDoneRecords: 0,
  completionInProgressRecords: 4321,
  waitingRecords: 0,
};

function row(key: string, label: string): BreakdownRow {
  return {
    key,
    label,
    headcount: null,
    people: 3,
    records: 9,
    done: 6,
    inProgress: 2,
    notStarted: 1,
    valid: 4,
    expired: 2,
  };
}

const ROWS: Record<string, BreakdownRow[]> = {
  team: [row("t1", "Team Zephyr")],
  cert_type: [row("ct1", "Kind Quasar")],
  provider: [row("p1", "Vendor Nimbus")],
  certificate: [row("c1", "Course Orion")],
};

const RANKING: RankingRow[] = [
  {
    memberId: "00000000-0000-0000-0000-000000000001",
    memberCode: "M001",
    fullName: "Ranked Person",
    teamName: "Team Zephyr",
    validCerts: 3,
    doneCerts: 4,
    inProgress: 1,
    rank: 1,
  },
];

const fail = () => Promise.reject(new Error("boom"));

async function renderPage(searchParams: { tour?: string | string[] } = {}): Promise<string> {
  return renderToStaticMarkup(await DashboardPage({ searchParams: Promise.resolve(searchParams) }));
}

/** Markup from `<section aria-label="title">` to the end of the page (sections render in a fixed order). */
function sectionHtml(html: string, title: string): string {
  const start = html.indexOf(`aria-label="${title}"`);
  expect(start, `section "${title}" is rendered`).toBeGreaterThanOrEqual(0);
  return html.slice(start);
}

const textOf = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  productTourSpy.mockClear();
  getCurrentUser.mockResolvedValue({
    id: "u1",
    email: "admin@certtracker.test",
    role: "admin",
    memberId: null,
    toursSeen: ["dashboard"],
  });
  getDashboardKpis.mockResolvedValue(KPIS);
  getBreakdown.mockImplementation(async (dimension) => ROWS[dimension]);
  getRanking.mockResolvedValue(RANKING);
});

describe("DashboardPage error isolation (admin)", () => {
  it("shows content and no error text when every query succeeds", async () => {
    const html = await renderPage();
    // 10 + 4 + 3 + 7 valid certificates: the figure the Overview tiles show.
    expect(textOf(html)).toContain("Valid certificates 24");
    expect(html).not.toContain("Could not load chart.");
    expect(html).not.toContain("Could not load &quot;");
    expect(html).toContain("Team Zephyr");
    expect(html).toContain("Ranked Person");
  });

  it("shows the Overview SectionError when the KPI query fails, and keeps the other sections", async () => {
    getDashboardKpis.mockImplementation(fail);
    const html = await renderPage();
    expect(html).toContain("Could not load &quot;Overview&quot;");
    expect(textOf(html)).not.toContain("Valid certificates");
    expect(html).toContain("Team Zephyr"); // Explorer still renders
    expect(html).toContain("Ranked Person"); // Ranking still renders
  });

  it("keeps the hero numbers and shows no chart error in Overview when the team breakdown fails", async () => {
    getBreakdown.mockImplementation(async (dimension) => {
      if (dimension === "team") throw new Error("boom");
      return ROWS[dimension];
    });
    const html = await renderPage();
    const overview = sectionHtml(html, "Overview");
    expect(textOf(overview)).toContain("Valid certificates 24");
    expect(overview).not.toContain("Could not load chart.");
    expect(html).not.toContain("Could not load &quot;Overview&quot;");
  });

  it("one failing Explorer tab shows its SectionError without blanking the other tabs", async () => {
    getBreakdown.mockImplementation(async (dimension) => {
      if (dimension === "team") throw new Error("boom");
      return ROWS[dimension];
    });
    const html = await renderPage();
    const explorer = sectionHtml(html, "Explorer");
    expect(explorer).toContain("Could not load &quot;By team&quot;");
    expect(explorer).not.toContain("No data yet");
    // The other tabs are still offered, with their loaded counts.
    for (const label of ["By certificate type", "By provider", "Popular certificates"]) {
      expect(explorer).toContain(label);
    }
    expect(html).not.toContain("Could not load &quot;Explorer&quot;");
  });

  it("shows the ranking SectionError when only the ranking query fails", async () => {
    getRanking.mockImplementation(fail);
    const html = await renderPage();
    expect(html).toContain("Could not load &quot;Individual ranking&quot;");
    expect(textOf(html)).toContain("Valid certificates 24");
    expect(html).toContain("Team Zephyr");
  });
});

describe("DashboardPage (manager)", () => {
  beforeEach(() => {
    listMembersMock.mockResolvedValue([]);
    listTeamOptionsMock.mockResolvedValue([{ id: "t1", name: "Team Zephyr" }]);
    getCurrentUser.mockResolvedValue({
      id: "u2",
      email: "manager@certtracker.test",
      role: "manager",
      memberId: null,
      toursSeen: ["dashboard"],
    });
    getRanking.mockClear();
  });

  it("does not load or show the individual ranking (the Team readiness list already ranks the team)", async () => {
    const html = await renderPage();
    expect(getRanking).not.toHaveBeenCalled();
    expect(html).not.toContain("Individual ranking");
    expect(html).not.toContain("Ranked Person");
    // The anonymous org totals were removed from the manager dashboard.
    expect(html).not.toContain("Across the department");
  });

  it("uses 'Your teams could not be loaded.' subtitle when managed teams fail (TC-29)", async () => {
    listTeamOptionsMock.mockRejectedValueOnce(new Error("teams boom"));
    const html = await renderPage();
    expect(html).toContain("Your teams could not be loaded.");
    expect(html).not.toContain("No teams assigned yet.");
  });

  it("omits '(0 members)' from subtitle when members fail to load (TC-25)", async () => {
    listMembersMock.mockRejectedValueOnce(new Error("members boom"));
    const html = await renderPage();
    expect(html).toContain("You look after Team Zephyr.");
    expect(html).not.toContain("(0 members)");
  });
});

describe("DashboardPage product tour autoStart", () => {
  it("passes tour='dashboard' and autoStart=false when dashboard is in toursSeen and ?tour=1 is absent", async () => {
    await renderPage();
    expect(productTourSpy).toHaveBeenCalledWith({
      tour: "dashboard",
      steps: expect.any(Array),
      autoStart: false,
    });
  });

  it("passes autoStart=true when only another tour has been seen", async () => {
    getCurrentUser.mockResolvedValue({
      id: "u1",
      email: "admin@certtracker.test",
      role: "admin",
      memberId: null,
      toursSeen: ["my-learning"],
    });
    await renderPage();
    expect(productTourSpy).toHaveBeenCalledWith({
      tour: "dashboard",
      steps: expect.any(Array),
      autoStart: true,
    });
  });

  it("passes autoStart=true when ?tour=1 is present even after dashboard tour was seen", async () => {
    await renderPage({ tour: "1" });
    expect(productTourSpy).toHaveBeenCalledWith({
      tour: "dashboard",
      steps: expect.any(Array),
      autoStart: true,
    });
  });
});
