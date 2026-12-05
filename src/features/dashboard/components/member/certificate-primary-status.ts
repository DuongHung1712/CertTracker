import { expiryDetail, expiryMeta, toExpiryStatus, type ExpiryTone } from "@/components/status/expiry";
import { RECORD_STATUS_LABEL, type RecordStatus } from "@/components/status/labels";
import { isApprovedDone, type ApprovalState } from "@/features/records/kind";
import type { CertificateKind } from "@/features/certificates/schema";

export type PrimaryStatusTone = ExpiryTone | "waiting" | "rejected" | "in-progress" | "neutral";

export type PrimaryStatus = {
  label: string;
  tone: PrimaryStatusTone;
  /** Secondary reason shown in tooltip/title and sr-only text, never as a second badge. */
  detail: string | null;
};

export type PrimaryStatusInput = {
  status: RecordStatus;
  approval: ApprovalState | null;
  renewed?: boolean;
  certificateCatalogueStatus?: "approved" | "pending" | "rejected" | null;
  expiryStatus: string | null;
  daysToExpiry: number | null;
  expiryDate: string | null;
  certificateKind: CertificateKind;
  approvalNote?: string | null;
};

/**
 * Resolves a single primary badge status for a member certificate row.
 *
 * Priority order:
 * 1. Waiting for approval (submission waiting or proposed catalogue item pending)
 * 2. Rejected (submission returned or proposed catalogue item rejected)
 * 3. Approved & done -> expiry status (Valid, Expires in 31-60 days, Expires within 30 days, Expired, No expiry, Not earned yet)
 * 4. All other statuses -> RecordStatusLabel (In progress, Not started, Completed)
 */
export function getPrimaryStatus(record: PrimaryStatusInput): PrimaryStatus {
  const isWaitingSubmission = record.status === "done" && record.approval === "waiting";
  const isCataloguePending = record.certificateCatalogueStatus === "pending";
  if (isWaitingSubmission || isCataloguePending) {
    const detail =
      isCataloguePending && isWaitingSubmission
        ? "Waiting for catalogue review and manager approval"
        : isCataloguePending
          ? "Waiting for catalogue review"
          : "Waiting for manager or admin approval";
    return {
      label: "Waiting for approval",
      tone: "waiting",
      detail,
    };
  }

  const isReturnedSubmission = record.status === "done" && record.approval === "returned";
  const isCatalogueRejected = record.certificateCatalogueStatus === "rejected";
  if (isReturnedSubmission || isCatalogueRejected) {
    const note = record.approvalNote?.trim();
    const detail = note
      ? note
      : isCatalogueRejected
        ? "Certificate proposal was rejected by an admin"
        : "Returned for changes";
    return {
      label: "Rejected",
      tone: "rejected",
      detail,
    };
  }

  if (isApprovedDone(record)) {
    const expiryStatus = toExpiryStatus(record.expiryStatus);
    const { tone, label } = expiryMeta(expiryStatus);
    const detail = expiryDetail({
      status: expiryStatus,
      daysToExpiry: record.daysToExpiry,
      expiryDate: record.expiryDate,
      kind: record.certificateKind,
    });
    return {
      label,
      tone,
      detail: detail !== label ? detail : null,
    };
  }

  if (record.status === "in_progress") {
    return { label: RECORD_STATUS_LABEL.in_progress, tone: "in-progress", detail: null };
  }

  if (record.status === "not_started") {
    return { label: RECORD_STATUS_LABEL.not_started, tone: "neutral", detail: null };
  }

  return { label: RECORD_STATUS_LABEL.done, tone: "neutral", detail: null };
}
