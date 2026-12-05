import { describe, expect, it } from "vitest";
import { doneRecord, makeRecord, noExpiryRecord } from "@/features/records/__fixtures__/record-row";
import { getPrimaryStatus } from "./certificate-primary-status";

describe("getPrimaryStatus", () => {
  it("prioritizes Waiting for approval over expiry status even when expiryStatus is Active or Expired (E1)", () => {
    const waitingActive = doneRecord(120, { approval: "waiting" });
    const status = getPrimaryStatus(waitingActive);
    expect(status.label).toBe("Waiting for approval");
    expect(status.tone).toBe("waiting");
    expect(status.detail).toBeTruthy();

    const waitingExpired = doneRecord(-5, { approval: "waiting" });
    const expiredStatus = getPrimaryStatus(waitingExpired);
    expect(expiredStatus.label).toBe("Waiting for approval");
    expect(expiredStatus.tone).toBe("waiting");
  });

  it("returns Waiting for approval when catalogue status is pending", () => {
    const cataloguePending = doneRecord(120, { approval: "approved", certificateCatalogueStatus: "pending" });
    const status = getPrimaryStatus(cataloguePending);
    expect(status.label).toBe("Waiting for approval");
    expect(status.tone).toBe("waiting");
    expect(status.detail).not.toContain("Awaiting admin approval");
  });

  it("prioritizes Waiting for approval over Rejected when both pending and returned occur", () => {
    const mixed = doneRecord(120, { approval: "returned", certificateCatalogueStatus: "pending" });
    expect(getPrimaryStatus(mixed).label).toBe("Waiting for approval");
  });

  it("returns Rejected for returned submissions and includes approvalNote as detail (E2)", () => {
    const returned = doneRecord(120, { approval: "returned", approvalNote: "Please upload clearer proof" });
    const status = getPrimaryStatus(returned);
    expect(status.label).toBe("Rejected");
    expect(status.tone).toBe("rejected");
    expect(status.detail).toBe("Please upload clearer proof");
  });

  it("returns Rejected for rejected catalogue proposals", () => {
    const rejected = doneRecord(120, { approval: "approved", certificateCatalogueStatus: "rejected" });
    const status = getPrimaryStatus(rejected);
    expect(status.label).toBe("Rejected");
    expect(status.tone).toBe("rejected");
    expect(status.detail).toBeTruthy();
  });

  it("returns expiry status for approved done records across all expiry states (E3)", () => {
    expect(getPrimaryStatus(doneRecord(120))).toMatchObject({ label: "Valid", tone: "active" });
    expect(getPrimaryStatus(doneRecord(45))).toMatchObject({ label: "Expires in 31–60 days", tone: "expiring-60" });
    expect(getPrimaryStatus(doneRecord(12))).toMatchObject({ label: "Expires within 30 days", tone: "expiring-soon" });
    expect(getPrimaryStatus(doneRecord(-5))).toMatchObject({ label: "Expired", tone: "expired" });
    expect(getPrimaryStatus(noExpiryRecord())).toMatchObject({ label: "No expiry", tone: "no-expiry" });
    expect(
      getPrimaryStatus(makeRecord({ status: "done", approval: "approved", expiryStatus: "N/A", daysToExpiry: null, expiryDate: null })),
    ).toMatchObject({ label: "Not earned yet", tone: "na" });
  });

  it("returns RecordStatusLabel for non-done and renewed/unapproved fallback states (E3)", () => {
    expect(
      getPrimaryStatus(makeRecord({ status: "in_progress", approval: null, expiryStatus: "N/A", daysToExpiry: null, expiryDate: null })),
    ).toEqual({ label: "In progress", tone: "in-progress", detail: null });

    expect(
      getPrimaryStatus(makeRecord({ status: "not_started", approval: null, expiryStatus: "N/A", daysToExpiry: null, expiryDate: null })),
    ).toEqual({ label: "Not started", tone: "neutral", detail: null });

    expect(getPrimaryStatus(doneRecord(120, { renewed: true }))).toEqual({
      label: "Completed",
      tone: "neutral",
      detail: null,
    });
  });
});
