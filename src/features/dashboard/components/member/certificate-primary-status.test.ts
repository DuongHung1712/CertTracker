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

  it("keeps the expiry badge of an approved record whose catalogue proposal is still pending, matching the Valid count", () => {
    const status = getPrimaryStatus(doneRecord(120, { approval: "approved", certificateCatalogueStatus: "pending" }));
    expect(status).toMatchObject({ label: "Valid", tone: "active" });
    expect(status.detail).toContain("waiting for admin review");
  });

  it("returns Waiting for approval for an unapproved record whose catalogue proposal is pending", () => {
    const status = getPrimaryStatus(
      makeRecord({ status: "in_progress", approval: null, certificateCatalogueStatus: "pending", expiryStatus: "N/A", daysToExpiry: null, expiryDate: null }),
    );
    expect(status).toMatchObject({ label: "Waiting for approval", tone: "waiting", detail: "Waiting for catalogue review" });
  });

  it("prioritizes Waiting for approval over Returned when both pending and returned occur", () => {
    const mixed = doneRecord(120, { approval: "returned", certificateCatalogueStatus: "pending" });
    expect(getPrimaryStatus(mixed).label).toBe("Waiting for approval");
  });

  it("returns Returned (decision #66 wording) for returned submissions with the note as detail (E2)", () => {
    const returned = doneRecord(120, { approval: "returned", approvalNote: "Please upload clearer proof" });
    const status = getPrimaryStatus(returned);
    expect(status.label).toBe("Returned");
    expect(status.tone).toBe("rejected");
    expect(status.detail).toBe("Please upload clearer proof");
  });

  it("returns Rejected for a rejected catalogue proposal on an unapproved record", () => {
    const rejected = doneRecord(120, { approval: "waiting", certificateCatalogueStatus: "rejected" });
    expect(getPrimaryStatus(rejected).label).toBe("Waiting for approval");
    const notDone = makeRecord({ status: "in_progress", approval: null, certificateCatalogueStatus: "rejected", expiryStatus: "N/A", daysToExpiry: null, expiryDate: null });
    expect(getPrimaryStatus(notDone)).toMatchObject({ label: "Rejected", tone: "rejected" });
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
