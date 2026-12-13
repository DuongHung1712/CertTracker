import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteRecord, removeEvidence, updateRecord } from "@/features/records/actions";
import type { RecordInput } from "@/features/records/schema";

const MEMBER_ID = "5eed0000-0000-0000-0000-00000000b001";
const OTHER_MEMBER_ID = "5eed0000-0000-0000-0000-00000000b002";
const RECORD_ID = "5eed0000-0000-0000-0000-00000000c001";
const update = vi.fn();
const storageRemove = vi.fn(async () => ({ error: null }));
const storageDelete = vi.fn(async () => undefined);
let savedApproval: "waiting" | "approved" | null = null;
let updateError: { code: string; message: string } | null = null;
let deleteRows: Array<{ id: string; member_id: string; evidence_path: string | null }> = [];
let readRecord: { id: string; member_id: string; evidence_path: string | null } | null = null;

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/storage/supabase-storage", () => ({
  createSupabaseStorage: () => ({ delete: storageDelete, upload: vi.fn() }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: readRecord, error: null }),
        }),
      }),
      update: (values: unknown) => {
        update(values);
        const chain: Record<string, unknown> = {};
        chain.eq = () => chain;
        chain.select = async () => ({ data: updateError ? null : [{ id: RECORD_ID, approval: savedApproval }], error: updateError });
        return chain;
      },
      delete: () => ({
        eq: () => ({
          select: async () => ({ data: deleteRows, error: null }),
        }),
      }),
    }),
    storage: { from: () => ({ remove: storageRemove }) },
  }),
}));

const memberEdit = {
  id: RECORD_ID,
  memberId: "5eed0000-0000-0000-0000-00000000b001",
  certificateId: "5eed0000-0000-0000-0000-00000000d001",
  courseId: null,
  status: "done",
  progress: 100,
  plannedExamDate: null,
  issuedDate: "2026-06-01",
  certificateUrl: null,
};

beforeEach(() => {
  update.mockClear();
  storageRemove.mockClear();
  storageDelete.mockClear();
  updateError = null;
  savedApproval = null;
  deleteRows = [];
  readRecord = null;
});

describe("updateRecord returns what the database decided", () => {
  it("passes the saved approval back", async () => {
    savedApproval = "waiting";
    expect(await updateRecord({ ...memberEdit } as unknown as RecordInput & { id: string })).toEqual({
      ok: true,
      data: { approval: "waiting" },
    });
  });
});

// R10: a member's form has no Notes field, so saving it must not wipe notes an admin or manager wrote.
describe("updateRecord and notes", () => {
  it("leaves the notes column alone when the input has no notes (member form)", async () => {
    expect(await updateRecord(memberEdit as RecordInput & { id: string })).toEqual({ ok: true, data: { approval: null } });
    expect(update).toHaveBeenCalledTimes(1);
    // `undefined` is dropped from the JSON body, so the column is not sent.
    expect((update.mock.calls[0][0] as { notes?: unknown }).notes).toBeUndefined();
  });

  it("treats notes: undefined the same as no notes", async () => {
    await updateRecord({ ...memberEdit, notes: undefined } as unknown as RecordInput & { id: string });
    // `undefined` is dropped from the JSON body, so the column is not sent.
    expect((update.mock.calls[0][0] as { notes?: unknown }).notes).toBeUndefined();
  });

  it("still clears notes when the admin form sends them blank", async () => {
    expect(await updateRecord({ ...memberEdit, notes: null } as RecordInput & { id: string })).toEqual({ ok: true, data: { approval: null } });
    expect(update.mock.calls[0][0]).toHaveProperty("notes", null);
  });

  it("writes notes the admin form sends", async () => {
    await updateRecord({ ...memberEdit, notes: "Booked for December" } as RecordInput & { id: string });
    expect(update.mock.calls[0][0]).toHaveProperty("notes", "Booked for December");
  });
});

describe("updateRecord and the course studied", () => {
  const edit = memberEdit as RecordInput & { id: string };

  it("sends the certificate and the course studied, so a switched certificate can clear the old course", async () => {
    await updateRecord({ ...edit, courseId: null });
    expect(update.mock.calls[0][0]).toMatchObject({ certificate_id: edit.certificateId, course_id: null });
  });

  it("explains a duplicate record", async () => {
    updateError = { code: "23505", message: "duplicate key" };
    expect(await updateRecord(edit)).toEqual({
      ok: false,
      error: "This member already has this one. Edit the existing entry instead of creating a new one.",
    });
  });

  it("explains a course that does not prepare for the certificate, apart from the status rule", async () => {
    updateError = { code: "23514", message: "course does not prepare for this certificate" };
    const mismatch = await updateRecord(edit);
    updateError = { code: "23514", message: 'new row violates check constraint "training_records_done_needs_issue"' };
    const status = await updateRecord(edit);
    expect(mismatch).toEqual({ ok: false, error: "That course does not prepare for this certificate. Choose another course or None (self-study)." });
    expect(status).toEqual({ ok: false, error: "Status, progress and date do not match." });
  });
});

describe("evidence path guards on deleteRecord and removeEvidence", () => {
  it("removes the storage object when deleting a record with an own evidence path (H6)", async () => {
    const validPath = `${MEMBER_ID}/${RECORD_ID}/1700000000.pdf`;
    deleteRows = [{ id: RECORD_ID, member_id: MEMBER_ID, evidence_path: validPath }];

    expect(await deleteRecord({ id: RECORD_ID })).toEqual({ ok: true, data: null });
    expect(storageRemove).toHaveBeenCalledWith([validPath]);
  });

  it("never removes a storage object whose path belongs to another member or record", async () => {
    deleteRows = [{ id: RECORD_ID, member_id: MEMBER_ID, evidence_path: `${OTHER_MEMBER_ID}/${RECORD_ID}/1.pdf` }];

    expect(await deleteRecord({ id: RECORD_ID })).toEqual({ ok: true, data: null });
    expect(storageRemove).not.toHaveBeenCalled();
  });

  it("guards storage.delete in removeEvidence to own folder only", async () => {
    const validPath = `${MEMBER_ID}/${RECORD_ID}/1700000000.pdf`;
    readRecord = { id: RECORD_ID, member_id: MEMBER_ID, evidence_path: validPath };
    expect(await removeEvidence({ id: RECORD_ID })).toEqual({ ok: true, data: null });
    expect(storageDelete).toHaveBeenCalledWith(validPath);

    storageDelete.mockClear();
    readRecord = { id: RECORD_ID, member_id: MEMBER_ID, evidence_path: `${OTHER_MEMBER_ID}/${RECORD_ID}/1.pdf` };
    expect(await removeEvidence({ id: RECORD_ID })).toEqual({ ok: true, data: null });
    expect(storageDelete).not.toHaveBeenCalled();
  });
});

