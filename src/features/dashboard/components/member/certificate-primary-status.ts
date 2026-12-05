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

const CATALOGUE_DETAIL = {
  pending: "Certificate proposal is waiting for admin review",
  rejected: "Certificate proposal was rejected by an admin",
} as const;

/**
 * Resolves a single primary badge status for a member certificate row.
 *
 * Priority order:
 * 1. Approved & done -> expiry status, the same predicate the Valid tile counts; a pending or rejected catalogue
 *    proposal only adds a detail, so the badge never contradicts the count.
 * 2. Waiting for approval (submission waiting or proposed catalogue item pending)
 * 3. Returned (submission returned for changes, decision #66) or Rejected (catalogue proposal rejected)
 * 4. All other statuses -> RecordStatusLabel (In progress, Not started, Completed)
 */
export function getPrimaryStatus(record: PrimaryStatusInput): PrimaryStatus {
  const catalogue = record.certificateCatalogueStatus;
  const catalogueDetail = catalogue === "pending" || catalogue === "rejected" ? CATALOGUE_DETAIL[catalogue] : null;

  if (isApprovedDone(record)) {
    const expiryStatus = toExpiryStatus(record.expiryStatus);
    const { tone, label } = expiryMeta(expiryStatus);
    const expiry = expiryDetail({
      status: expiryStatus,
      daysToExpiry: record.daysToExpiry,
      expiryDate: record.expiryDate,
      kind: record.certificateKind,
    });
    const detail = [expiry !== label ? expiry : null, catalogueDetail].filter(Boolean).join(". ");
    return { label, tone, detail: detail || null };
  }

  const isWaitingSubmission = record.status === "done" && record.approval === "waiting";
  if (isWaitingSubmission || catalogue === "pending") {
    const detail =
      catalogue === "pending" && isWaitingSubmission
        ? "Waiting for catalogue review and manager approval"
        : catalogue === "pending"
          ? "Waiting for catalogue review"
          : "Waiting for manager or admin approval";
    return { label: "Waiting for approval", tone: "waiting", detail };
  }

  if (record.status === "done" && record.approval === "returned") {
    return { label: "Returned", tone: "rejected", detail: record.approvalNote?.trim() || "Returned for changes" };
  }

  if (catalogue === "rejected") {
    return { label: "Rejected", tone: "rejected", detail: record.approvalNote?.trim() || CATALOGUE_DETAIL.rejected };
  }

  if (record.status === "in_progress") {
    return { label: RECORD_STATUS_LABEL.in_progress, tone: "in-progress", detail: null };
  }

  if (record.status === "not_started") {
    return { label: RECORD_STATUS_LABEL.not_started, tone: "neutral", detail: null };
  }

  return { label: RECORD_STATUS_LABEL.done, tone: "neutral", detail: null };
}
