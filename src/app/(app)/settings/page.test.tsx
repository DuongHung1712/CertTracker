import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
const listNotificationRuns = vi.fn();
const listCareerRoles = vi.fn();
const getAiReaderSettings = vi.fn();

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
}));
vi.mock("@/features/auth/queries", () => ({ getCurrentUser: () => getCurrentUser() }));
vi.mock("@/features/notifications/queries", () => ({ listNotificationRuns: () => listNotificationRuns() }));
vi.mock("@/features/career/queries", () => ({ listCareerRoles: () => listCareerRoles() }));
vi.mock("@/features/ai/queries", () => ({ getAiReaderSettings: () => getAiReaderSettings() }));
vi.mock("@/features/career/components/career-roles-section", () => ({ CareerRolesSection: () => <div>CareerRoles</div> }));
vi.mock("@/features/ai/components/ai-reader-settings", () => ({ AiReaderSettings: () => <div>AiReaderSettings</div> }));
vi.mock("@/features/notifications/components/notification-runs", () => ({ NotificationRuns: () => <div>NotificationRuns</div> }));

const { default: SettingsPage } = await import("./page");

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  getCurrentUser.mockResolvedValue({ id: "u-admin", email: "admin@example.com", role: "admin", memberId: null });
  listNotificationRuns.mockResolvedValue([]);
  listCareerRoles.mockResolvedValue([]);
});

describe("SettingsPage AI reader section (TC-24, TC-26)", () => {
  it("shows SectionError when getAiReaderSettings rejects", async () => {
    getAiReaderSettings.mockRejectedValueOnce(new Error("RPC failed"));
    const html = renderToStaticMarkup(await SettingsPage());
    expect(html).toContain('Could not load &quot;AI certificate reader&quot;');
  });

  it("hides the AI reader section cleanly when getAiReaderSettings returns null", async () => {
    getAiReaderSettings.mockResolvedValueOnce(null);
    const html = renderToStaticMarkup(await SettingsPage());
    expect(html).not.toContain('Could not load &quot;AI certificate reader&quot;');
    expect(html).not.toContain("AiReaderSettings");
  });
});
