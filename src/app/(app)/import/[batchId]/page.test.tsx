import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
const getImportBatch = vi.fn();
const listImportRows = vi.fn();
const loadExistingNames = vi.fn();
const notFound = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
  notFound: () => notFound(),
}));
vi.mock("@/features/auth/queries", () => ({ getCurrentUser: () => getCurrentUser() }));
vi.mock("@/features/import/queries", () => ({
  getImportBatch: (...args: unknown[]) => getImportBatch(...args),
  listImportRows: (...args: unknown[]) => listImportRows(...args),
  loadExistingNames: () => loadExistingNames(),
}));
vi.mock("@/features/import/components/batch-preview", () => ({
  BatchPreview: ({ batch }: { batch: { fileName: string } }) => <div>Preview: {batch.fileName}</div>,
}));

const { default: ImportBatchPage, generateMetadata } = await import("./page");

const BATCH_ID = "5eed0000-0000-0000-0000-00000000d001";

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  getCurrentUser.mockResolvedValue({ id: "u-admin", email: "admin@example.com", role: "admin", memberId: null });
});

describe("ImportBatchPage", () => {
  it("generates Import preview metadata without querying batch data", async () => {
    await expect(generateMetadata({ params: Promise.resolve({ batchId: "not-a-uuid" }) })).resolves.toEqual({
      title: "Import preview",
    });
    expect(getImportBatch).not.toHaveBeenCalled();
  });

  it("redirects non-admin users to /dashboard", async () => {
    getCurrentUser.mockResolvedValueOnce({
      id: "member-1",
      email: "member@example.com",
      role: "member",
      memberId: "m-1",
    });

    await expect(ImportBatchPage({ params: Promise.resolve({ batchId: BATCH_ID }) })).rejects.toThrow(
      "redirect:/dashboard",
    );
  });

  it("triggers notFound() for a non-UUID batchId before querying the database", async () => {
    await expect(ImportBatchPage({ params: Promise.resolve({ batchId: "not-a-uuid" }) })).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    expect(getImportBatch).not.toHaveBeenCalled();
  });

  it("renders SectionError when getImportBatch throws instead of calling notFound (TC-28)", async () => {
    getImportBatch.mockRejectedValueOnce(new Error("DB timeout"));

    const html = renderToStaticMarkup(await ImportBatchPage({ params: Promise.resolve({ batchId: BATCH_ID }) }));

    expect(notFound).not.toHaveBeenCalled();
    expect(html).toContain('Could not load &quot;Import batch&quot;');
  });

  it("still calls notFound when getImportBatch returns null", async () => {
    getImportBatch.mockResolvedValueOnce(null);

    await expect(ImportBatchPage({ params: Promise.resolve({ batchId: BATCH_ID }) })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalledTimes(1);
  });

  it("renders SectionError for Rows when listImportRows or loadExistingNames throws", async () => {
    getImportBatch.mockResolvedValueOnce({ id: BATCH_ID, fileName: "certs.xlsx", status: "parsed" });
    listImportRows.mockRejectedValueOnce(new Error("rows error"));
    loadExistingNames.mockResolvedValueOnce({ members: [], certificates: [], courses: [], teams: [] });

    const html = renderToStaticMarkup(await ImportBatchPage({ params: Promise.resolve({ batchId: BATCH_ID }) }));

    expect(html).toContain("certs.xlsx");
    expect(html).toContain('Could not load &quot;Rows&quot;');
  });
});
