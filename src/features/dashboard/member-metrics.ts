import { isApprovedDone, isCompletion, isExam } from "@/features/records/kind";
import type { RecordRow } from "@/features/records/queries";
import { VN_TIME_ZONE } from "@/lib/dates";

export type MemberTab = "all" | "valid" | "expiring" | "in_progress";
export type MemberSort = "expiry" | "name";

export type AttentionUrgency = "expired" | "urgent" | "expiring";

export type AttentionRecord = {
  record: RecordRow;
  urgency: AttentionUrgency;
};

/** A record with a known number of days to expiry. */
export type DatedRecord = RecordRow & { daysToExpiry: number };

export type MemberKpis = {
  total: number;
  /** Exam certificates held or planned, and done ones: the denominator of the validity rate. */
  examCount: number;
  examDoneCount: number;
  completionCount: number;
  /** Finished course completions: credentials that never expire. */
  completionDoneCount: number;
  validCount: number;
  /** Completed items returned for changes: included in Needs action (decision #66). */
  returnedCount: number;
  /** Distinct records needing member action (expired, expiring, or returned). */
  needsActionCount: number;
  /** Completed items not approved yet: in no count, still listed. */
  waitingCount: number;
  expiringCount: number;
  leastDaysRecord: DatedRecord | null;
  inProgressCount: number;
  inProgressRows: RecordRow[];
  expiredCount: number;
  /** Items not started yet: what the member has planned or still has to schedule. */
  notStartedCount: number;
  /** Not-started item with the nearest planned date, else the first not-started one; null when nothing is planned. */
  nextPlanned: RecordRow | null;
  /** Most actively progressed in-progress record */
  activeInProgress: RecordRow | null;
};

/**
 * Given name from full name for conversational greeting.
 * Vietnamese names: last token (e.g. "Chau" from "Le Minh Chau", "An" from "Nguyen Van An").
 * Single-word names: that word. Empty fallback: "there".
 */
export function extractFirstName(fullName: string): string {
  const trimmed = fullName.trim();
  if (!trimmed) return "there";
  const tokens = trimmed.split(/\s+/);
  return tokens[tokens.length - 1];
}

/**
 * Time of day in Asia/Ho_Chi_Minh:
 * - morning: 05:00 - 11:59
 * - afternoon: 12:00 - 17:59
 * - evening: 18:00 - 04:59
 */
export function getGreetingTimeOfDay(now: Date = new Date()): "morning" | "afternoon" | "evening" {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: VN_TIME_ZONE,
    hour: "numeric",
    hour12: false,
    hourCycle: "h23",
  });
  const hour = Number.parseInt(formatter.format(now), 10);
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 18) return "afternoon";
  return "evening";
}

/**
 * Conversational greeting: "Good morning, Chau"
 */
export function getGreeting(fullName: string, now: Date = new Date()): string {
  const timeOfDay = getGreetingTimeOfDay(now);
  const firstName = extractFirstName(fullName);
  return `Good ${timeOfDay}, ${firstName}`;
}

/**
 * Day thresholds of the SQL view column `expiry_status()` (20260928000003_expiry_view.sql):
 * `< 0` Expired, `0..URGENT_WINDOW_DAYS` Expiring Soon, `..EXPIRING_WINDOW_DAYS` Expiring in 60d, above that Active.
 * Keep these in step with the SQL.
 */
export const EXPIRING_WINDOW_DAYS = 60;
export const URGENT_WINDOW_DAYS = 30;

export type ExpiryWindow = "expired" | "urgent" | "expiring" | "later" | "none";

/** Where a certificate's days-to-expiry falls; `none` means no date (No Expiry or N/A). */
export function expiryWindow(daysToExpiry: number | null): ExpiryWindow {
  if (daysToExpiry === null) return "none";
  if (daysToExpiry < 0) return "expired";
  if (daysToExpiry <= URGENT_WINDOW_DAYS) return "urgent";
  if (daysToExpiry <= EXPIRING_WINDOW_DAYS) return "expiring";
  return "later";
}

// Counting only: Waiting and Returned items stay in every list.
const isDone = isApprovedDone;
const isExpired = (r: RecordRow): boolean => isExam(r) && isDone(r) && expiryWindow(r.daysToExpiry) === "expired";
/** Done exam and not expired; an exam certificate without an expiry date counts as valid. A completion never expires and is not "valid". */
const isValid = (r: RecordRow): boolean => isExam(r) && isDone(r) && expiryWindow(r.daysToExpiry) !== "expired";
const isExpiring = (r: RecordRow): boolean => {
  const window = expiryWindow(r.daysToExpiry);
  return isExam(r) && isDone(r) && (window === "urgent" || window === "expiring");
};
const isInProgress = (r: RecordRow): boolean => r.status === "in_progress";

const isNotStarted = (r: RecordRow): boolean => r.status === "not_started";
/** A valid exam certificate or a finished course completion (completions never expire). */
const isHeld = (r: RecordRow): boolean => isValid(r) || (isCompletion(r) && isDone(r));
const isReturned = (r: RecordRow): boolean => r.status === "done" && r.approval === "returned";
const isNeedsAction = (r: RecordRow): boolean => isExpired(r) || isExpiring(r) || isReturned(r);

/** The four dashboard tiles (and the waiting part of Held); each one opens /me already narrowed to its items. */
export const MEMBER_VIEWS = ["held", "needs-action", "in-progress", "up-next", "waiting"] as const;
export type MemberView = (typeof MEMBER_VIEWS)[number];
export const MEMBER_VIEW_LABEL: Record<MemberView, string> = {
  held: "Valid",
  "needs-action": "Needs action",
  "in-progress": "In progress",
  "up-next": "Up next",
  waiting: "Waiting for approval",
};
const VIEW_FILTERS: Record<MemberView, (r: RecordRow) => boolean> = {
  held: isHeld,
  "needs-action": isNeedsAction,
  "in-progress": isInProgress,
  "up-next": isNotStarted,
  waiting: (r) => r.status === "done" && r.approval === "waiting",
};

export function parseMemberView(raw: unknown): MemberView | undefined {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return (MEMBER_VIEWS as readonly unknown[]).includes(value) ? (value as MemberView) : undefined;
}

export const inMemberView = (record: RecordRow, view: MemberView): boolean => VIEW_FILTERS[view](record);

const TAB_FILTERS: Record<MemberTab, (r: RecordRow) => boolean> = {
  all: () => true,
  // Same as the Valid tile: valid exams and finished course completions.
  valid: isHeld,
  expiring: isExpiring,
  in_progress: isInProgress,
};

const hasDays = (r: RecordRow): r is DatedRecord => r.daysToExpiry !== null;

/**
 * Finds the certificate needing member attention.
 * Returns null when nothing expires within 60 days and nothing is expired.
 * Expired certificates take highest priority.
 * A renewed record no longer counts (isDone), and a certificate with a renewal in progress is skipped.
 */
export function getAttentionRecord(records: RecordRow[]): AttentionRecord | null {
  const inProgressCertIds = new Set(
    records.filter((r) => r.status === "in_progress").map((r) => r.certificateId),
  );
  const dated = records.filter(
    (r): r is DatedRecord =>
      isDone(r) &&
      r.expiryDate !== null &&
      hasDays(r) &&
      !inProgressCertIds.has(r.certificateId),
  );

  // Pick the most recently expired (closest to 0)
  const expired = dated.filter(isExpired).sort((a, b) => b.daysToExpiry - a.daysToExpiry);
  if (expired.length > 0) return { record: expired[0], urgency: "expired" };

  // Otherwise the one with the least days left within the window
  const expiring = dated.filter(isExpiring).sort((a, b) => a.daysToExpiry - b.daysToExpiry);
  if (expiring.length === 0) return null;
  const urgency: AttentionUrgency = expiryWindow(expiring[0].daysToExpiry) === "urgent" ? "urgent" : "expiring";
  return { record: expiring[0], urgency };
}

/**
 * Calculates member personal KPIs from their own records.
 */
export function calculateMemberKpis(records: RecordRow[]): MemberKpis {
  const expiringRows = records.filter((r): r is DatedRecord => isExpiring(r) && hasDays(r));
  const inProgressRows = records.filter(isInProgress);
  const validRows = records.filter(isValid);
  const notStartedRows = records.filter(isNotStarted);
  const nextPlanned =
    notStartedRows
      .filter((r) => r.plannedExamDate !== null)
      .sort((a, b) => a.plannedExamDate!.localeCompare(b.plannedExamDate!))[0] ??
    notStartedRows[0] ??
    null;

  const activeInProgress =
    inProgressRows.slice().sort((a, b) => (b.progress ?? 0) - (a.progress ?? 0))[0] ?? null;

  const expiredCount = records.filter(isExpired).length;
  const expiringCount = expiringRows.length;
  const returnedCount = records.filter(isReturned).length;
  const needsActionCount = records.filter(isNeedsAction).length;

  return {
    total: records.length,
    examCount: records.filter(isExam).length,
    examDoneCount: records.filter((r) => isExam(r) && isDone(r)).length,
    completionCount: records.filter(isCompletion).length,
    completionDoneCount: records.filter((r) => isCompletion(r) && isDone(r)).length,
    validCount: validRows.length,
    returnedCount,
    needsActionCount,
    waitingCount: records.filter((r) => r.status === "done" && r.approval === "waiting").length,
    expiringCount,
    leastDaysRecord: expiringRows.sort((a, b) => a.daysToExpiry - b.daysToExpiry)[0] ?? null,
    inProgressCount: inProgressRows.length,
    inProgressRows,
    expiredCount,
    notStartedCount: notStartedRows.length,
    nextPlanned,
    activeInProgress,
  };
}

/**
 * Tab counts for the filter tabs of the member dashboard list.
 */
export function getMemberTabCounts(records: RecordRow[]): Record<MemberTab, number> {
  return {
    all: records.filter(TAB_FILTERS.all).length,
    valid: records.filter(TAB_FILTERS.valid).length,
    expiring: records.filter(TAB_FILTERS.expiring).length,
    in_progress: records.filter(TAB_FILTERS.in_progress).length,
  };
}

const collatorVi = new Intl.Collator("vi");

/**
 * Filters and sorts member records for the dashboard list.
 */
export function filterMemberRecords(
  records: RecordRow[],
  tab: MemberTab,
  sort: MemberSort = "expiry",
): RecordRow[] {
  const filtered = records.filter(TAB_FILTERS[tab] ?? TAB_FILTERS.all);

  return [...filtered].sort((a, b) => {
    if (sort === "name") {
      return collatorVi.compare(a.certificateName, b.certificateName);
    }

    // Default: sort by expiry
    // Expiring / dated records come first in ascending order of daysToExpiry
    const daysA = a.daysToExpiry;
    const daysB = b.daysToExpiry;

    if (daysA !== null && daysB !== null) {
      if (daysA !== daysB) return daysA - daysB;
      return collatorVi.compare(a.certificateName, b.certificateName);
    }
    if (daysA !== null && daysB === null) return -1;
    if (daysA === null && daysB !== null) return 1;

    return collatorVi.compare(a.certificateName, b.certificateName);
  });
}
