import { beforeEach, describe, expect, it, vi } from "vitest";

const getCurrentUser = vi.fn();
const getImportBatch = vi.fn();
const listImportRows = vi.fn();
const loadExistingNames = vi.fn();

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("@/features/auth/queries", () => ({
  getCurrentUser: () => getCurrentUser(),
}));

vi.mock("@/features/import/queries", () => ({
  getImportBatch: (id: string) => getImportBatch(id),
  listImportRows: (id: string) => listImportRows(id),
  loadExistingNames: () => loadExistingNames(),
}));

vi.mock("@/features/import/components/batch-preview", () => ({
  BatchPreview: () => null,
}));

const { default: ImportBatchPage, generateMetadata } = await import("./page");

describe("ImportBatchPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getCurrentUser.mockResolvedValue({
      id: "admin-1",
      email: "admin@example.com",
      role: "admin",
      memberId: null,
    });
  });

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

    await expect(
      ImportBatchPage({ params: Promise.resolve({ batchId: "00000000-0000-0000-0000-000000000001" }) }),
    ).rejects.toThrow("redirect:/dashboard");
  });

  it("triggers notFound() for a non-UUID batchId before querying the database", async () => {
    await expect(ImportBatchPage({ params: Promise.resolve({ batchId: "not-a-uuid" }) })).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    expect(getImportBatch).not.toHaveBeenCalled();
  });

  it("triggers notFound() when a valid UUID batch does not exist", async () => {
    getImportBatch.mockResolvedValueOnce(null);

    await expect(
      ImportBatchPage({ params: Promise.resolve({ batchId: "00000000-0000-0000-0000-000000000001" }) }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(getImportBatch).toHaveBeenCalledWith("00000000-0000-0000-0000-000000000001");
  });
});
