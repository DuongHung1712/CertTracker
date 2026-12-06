"use client";

import Link from "next/link";
import { useState } from "react";
import {
  Award,
  CircleCheck,
  CircleDashed,
  CircleX,
  Clock,
  FileText,
  GraduationCap,
  Hourglass,
  Infinity as InfinityIcon,
  LoaderCircle,
  Minus,
  Pencil,
  Plus,
  Trash2,
  TriangleAlert,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/data/empty-state";
import type { CertificateChoice } from "@/features/records/certificate-course";
import { Button, buttonVariants } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  filterMemberRecords,
  getMemberTabCounts,
  inMemberView,
  type MemberSort,
  type MemberTab,
} from "@/features/dashboard/member-metrics";
import {
  getPrimaryStatus,
  type PrimaryStatus,
  type PrimaryStatusTone,
} from "@/features/dashboard/components/member/certificate-primary-status";
import { isApprovedDone, isRecordDeletableByMember, kindCounts, learningPath } from "@/features/records/kind";
import { CERTIFICATE_KIND_LABEL, CERTIFICATE_KIND_NOUN } from "@/features/certificates/schema";
import { RecordSheet } from "@/features/records/components/record-sheet";
import { deleteRecord } from "@/features/records/actions";
import type { RecordRow } from "@/features/records/queries";
import { formatDate } from "@/lib/format";
import { pluralize } from "@/lib/plural";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

// Literal class strings so Tailwind generates them; status utilities match ExpiryBadge.
const TILE: Record<PrimaryStatusTone, string> = {
  active: "border-status-active-border bg-status-active-bg text-status-active-fg",
  "expiring-60": "border-status-expiring-60-border bg-status-expiring-60-bg text-status-expiring-60-fg",
  "expiring-soon": "border-status-expiring-soon-border bg-status-expiring-soon-bg text-status-expiring-soon-fg",
  expired: "border-status-expired-border bg-status-expired-bg text-status-expired-fg",
  "no-expiry": "border-status-no-expiry-border bg-status-no-expiry-bg text-status-no-expiry-fg",
  na: "border-status-na-border bg-status-na-bg text-status-na-fg",
  waiting: "border-border bg-secondary text-secondary-foreground",
  rejected: "border-destructive/30 bg-destructive/10 text-destructive",
  "in-progress": "border-primary/20 bg-primary/10 text-primary",
  neutral: "border-border bg-muted text-muted-foreground",
};

const BADGE_TONE_CLASS: Record<PrimaryStatusTone, string> = {
  ...TILE,
  expired: "border-status-expired-border bg-status-expired-bg text-status-expired-fg font-semibold",
  rejected: "border-destructive/30 bg-destructive/10 text-destructive font-semibold",
};

const BADGE_ICON: Record<PrimaryStatusTone, LucideIcon> = {
  active: CircleCheck,
  "expiring-60": Clock,
  "expiring-soon": TriangleAlert,
  expired: CircleX,
  "no-expiry": InfinityIcon,
  na: Minus,
  waiting: Hourglass,
  rejected: Undo2,
  "in-progress": LoaderCircle,
  neutral: CircleDashed,
};

const LIVE_DOT_TONES = new Set<PrimaryStatusTone>(["active", "expiring-60", "expiring-soon", "expired", "no-expiry"]);

function PrimaryStatusBadge({ status, counted }: { status: PrimaryStatus; counted: boolean }) {
  const Icon = BADGE_ICON[status.tone];
  const showLiveDot = counted && LIVE_DOT_TONES.has(status.tone);
  const badge = (
    <span
      data-slot="primary-status-badge"
      data-status-tone={status.tone}
      title={status.detail ?? undefined}
      className={cn(
        "inline-flex h-6 items-center gap-1 rounded-sm border px-1.5 text-caption font-medium whitespace-nowrap",
        BADGE_TONE_CLASS[status.tone],
      )}
    >
      {showLiveDot && <span className="vault-live-dot" aria-hidden />}
      <Icon aria-hidden className="size-3.5 shrink-0" />
      {status.label}
      {status.detail && <span className="sr-only">, {status.detail}</span>}
    </span>
  );

  if (!status.detail) return badge;

  return (
    <Tooltip>
      <TooltipTrigger render={badge} />
      <TooltipContent>{status.detail}</TooltipContent>
    </Tooltip>
  );
}

/** The icon tells the kind apart (exam vs course); the colour tells the status. */
const KIND_ICON = { exam: Award, completion: GraduationCap } as const;

const VIEW_ALL_HREF: Record<MemberTab, string> = {
  all: "/me",
  valid: "/me?view=held",
  expiring: "/me?view=needs-action",
  in_progress: "/me?tab=learning&status=in_progress",
};

/** "2 exam certificates, 1 course certificate": the two kinds are counted apart, never as one "certificates". */
function learningSummary(records: RecordRow[]): string {
  const { exam, completion } = kindCounts(records);
  return `${pluralize(exam, "exam certificate")}, ${pluralize(completion, "course certificate")}`;
}

export function MemberCertificatesList({
  fullName,
  records,
  certificateOptions,
  providers,
  aiReaderEnabled = false,
  memberId,
  sheetOpen,
  onSheetOpenChange,
  editingRecord,
  onEditRecord,
}: {
  fullName: string;
  records: RecordRow[];
  certificateOptions: CertificateChoice[];
  providers?: { id: string; name: string }[];
  aiReaderEnabled?: boolean;
  memberId: string;
  sheetOpen: boolean;
  onSheetOpenChange: (open: boolean) => void;
  editingRecord: RecordRow | null;
  onEditRecord: (record: RecordRow | null) => void;
}) {
  const [tab, setTab] = useState<MemberTab>("all");
  const [sort, setSort] = useState<MemberSort>("expiry");

  const tabCounts = getMemberTabCounts(records);
  const filteredRecords = filterMemberRecords(records, tab, sort);
  const visibleRecords = filteredRecords.slice(0, 8);
  const hasMore = filteredRecords.length > 8;
  const viewAllHref = VIEW_ALL_HREF[tab];
  // `all` and `valid` match /me and /me?view=held 1-to-1 (`isHeld`); `needs-action` also includes expired items.
  const viewAllLabel = tab === "all" || tab === "valid" ? `View all (${filteredRecords.length})` : "View all in My certificates";

  const [confirmDeleteRecord, setConfirmDeleteRecord] = useState<RecordRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  function handleAdd() {
    onEditRecord(null);
    onSheetOpenChange(true);
  }

  function handleEdit(record: RecordRow) {
    onEditRecord(record);
    onSheetOpenChange(true);
  }

  return (
    <section
      aria-label="My certificates"
      className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4"
    >
      {/* Header and Filter strip */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col">
            <h2 className="text-section-title font-semibold text-foreground">My certificates</h2>
            <p className="text-caption text-muted-foreground">
              {`${learningSummary(records)} for ${fullName}`}
            </p>
          </div>

          {records.length > 0 && (
            <div className="flex items-center gap-2 self-start sm:self-center">
              <span className="text-caption text-muted-foreground">Sort:</span>
              <Select value={sort} onValueChange={(val) => setSort(val as MemberSort)}>
                <SelectTrigger className="h-8 w-28 text-caption" aria-label="Sort certificates">
                  <SelectValue>{(v: MemberSort) => (v === "name" ? "Name" : "Expiry")}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="expiry">Expiry</SelectItem>
                  <SelectItem value="name">Name</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
        </div>

        {records.length > 0 && (
          <Tabs value={tab} onValueChange={(val) => setTab(val as MemberTab)} className="w-full">
            <TabsList className="h-auto w-fit max-w-full flex-wrap justify-start gap-1 overflow-visible rounded-md bg-muted/60 p-1 group-data-horizontal/tabs:h-auto">
              <TabsTrigger value="all" className="h-auto min-h-8 flex-none whitespace-nowrap px-3 py-1.5 text-caption">
                {`All (${tabCounts.all})`}
              </TabsTrigger>
              <TabsTrigger value="valid" className="h-auto min-h-8 flex-none whitespace-nowrap px-3 py-1.5 text-caption">
                {`Valid (${tabCounts.valid})`}
              </TabsTrigger>
              <TabsTrigger value="expiring" className="h-auto min-h-8 flex-none whitespace-nowrap px-3 py-1.5 text-caption">
                {`Expiring within 60 days (${tabCounts.expiring})`}
              </TabsTrigger>
            </TabsList>
          </Tabs>
        )}
      </div>

      {records.length === 0 ? (
        <EmptyState
          title="Nothing added yet"
          description="Passed an exam or finished a course? Add the certificate with its evidence."
          action={
            <Button onClick={handleAdd}>
              <Plus className="size-4" aria-hidden="true" />
              Add your first certificate
            </Button>
          }
        />
      ) : visibleRecords.length === 0 ? (
        <EmptyState
          title="Nothing in this filter"
          description="Select another filter tab to see the rest."
        />
      ) : (
        <div className="flex flex-col gap-3">
          {visibleRecords.map((record) => {
            // Verified uses the same `held` predicate as the Valid KPI tile and Valid filter tab.
            const isVerified = inMemberView(record, "held");
            // A held credential (approved, not renewed) reads as a certificate in the Credential Vault style.
            const isHeld = isApprovedDone(record);
            const primaryStatus = getPrimaryStatus(record);
            const tone = primaryStatus.tone;
            const tileClassName = TILE[tone];
            const TileIcon = KIND_ICON[record.certificateKind];

            return (
              <div
                key={record.id}
                data-slot="card"
                data-verified={isVerified ? "true" : undefined}
                className="vault-card flex flex-col gap-2.5 rounded-lg border border-border/80 bg-background/50 p-3.5 transition-colors hover:border-border"
              >
                {/* Main Row */}
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      title={CERTIFICATE_KIND_LABEL[record.certificateKind]}
                      data-tone={tone}
                      data-sealed={isHeld ? "true" : undefined}
                      className={cn("size-9 shrink-0 rounded-md border flex items-center justify-center", tileClassName)}
                    >
                      <TileIcon className="size-4" aria-hidden="true" />
                      <span className="sr-only">{CERTIFICATE_KIND_LABEL[record.certificateKind]}</span>
                    </div>

                    <div className="flex flex-col min-w-0">
                      <h3 className="text-body font-semibold text-foreground leading-snug line-clamp-2 break-words" title={record.certificateName}>
                        {record.certificateName}
                      </h3>
                      {[record.providerName, record.certTypeName].filter(Boolean).length > 0 && (
                        <p className="text-caption text-muted-foreground truncate">
                          {[record.providerName, record.certTypeName].filter(Boolean).join(" · ")}
                        </p>
                      )}
                      {record.certificateKind === "exam" && (
                        <p className="text-caption text-muted-foreground truncate">{learningPath(record)}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex min-w-0 flex-wrap items-center gap-2 self-start sm:shrink-0 sm:flex-nowrap sm:self-center">
                    <PrimaryStatusBadge status={primaryStatus} counted={isHeld} />

                    <div className="flex items-center gap-1">
                      {record.hasEvidence && (
                        <Tooltip>
                          <TooltipTrigger
                            render={
                              <Button
                                variant="ghost"
                                size="icon"
                                nativeButton={false}
                                render={
                                  <a
                                    href={`/api/records/${record.id}/evidence`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                  />
                                }
                                aria-label={`View evidence for ${record.certificateName}`}
                              >
                                <FileText className="size-4" aria-hidden="true" />
                              </Button>
                            }
                          />
                          <TooltipContent side="top">View evidence</TooltipContent>
                        </Tooltip>
                      )}


                      <Tooltip>
                        <TooltipTrigger
                          render={
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handleEdit(record)}
                              aria-label={`Edit ${record.certificateName}`}
                            >
                              <Pencil className="size-4" aria-hidden="true" />
                            </Button>
                          }
                        />
                        <TooltipContent side="top">Edit</TooltipContent>
                      </Tooltip>

                      {isRecordDeletableByMember(record) && (
                        <Tooltip>
                          <TooltipTrigger
                            render={
                              <Button
                                variant="ghost"
                                size="icon"
                                className="text-muted-foreground hover:text-destructive"
                                onClick={() => setConfirmDeleteRecord(record)}
                                aria-label={`Delete ${record.certificateName}`}
                              >
                                <Trash2 className="size-4" aria-hidden="true" />
                              </Button>
                            }
                          />
                          <TooltipContent side="top">Delete</TooltipContent>
                        </Tooltip>
                      )}
                    </div>
                  </div>
                </div>

                {/* Credential Vault only (hidden in Classic): the record line of a held credential. */}
                {isHeld && (
                  <dl className="vault-credential-strip">
                    <div>
                      <dt>Issued</dt>
                      <dd>{record.issuedDate ? formatDate(record.issuedDate) : "—"}</dd>
                    </div>
                    <div>
                      <dt>Valid to</dt>
                      <dd>{record.expiryDate ? formatDate(record.expiryDate) : "No expiry"}</dd>
                    </div>
                    <div>
                      <dt>Holder</dt>
                      <dd>{record.memberCode}</dd>
                    </div>
                  </dl>
                )}

              </div>
            );
          })}
        </div>
      )}

      {hasMore && (
        <div className="flex justify-center border-t border-border pt-3">
          <Link
            href={viewAllHref}
            className={cn(buttonVariants({ variant: "outline" }))}
          >
            {viewAllLabel}
          </Link>
        </div>
      )}

      <RecordSheet
        open={sheetOpen}
        onOpenChange={onSheetOpenChange}
        editing={editingRecord}
        memberOptions={[]}
        certificateOptions={certificateOptions}
        providers={providers}
        aiReaderEnabled={aiReaderEnabled}
        showCompanyFields={false}
        fixedMemberId={memberId}
        viewerMemberId={memberId}
        canDelete={false}
        records={records}
        onEditExisting={handleEdit}
      />

      <ConfirmDialog
        open={!!confirmDeleteRecord}
        onOpenChange={(open) => !open && setConfirmDeleteRecord(null)}
        title={confirmDeleteRecord ? `Delete ${confirmDeleteRecord.certificateName}?` : ""}
        description={`The ${confirmDeleteRecord ? CERTIFICATE_KIND_NOUN[confirmDeleteRecord.certificateKind] : "certificate"} and its evidence file will be deleted. This cannot be undone.`}
        confirmLabel={`Delete ${confirmDeleteRecord ? CERTIFICATE_KIND_NOUN[confirmDeleteRecord.certificateKind] : "certificate"}`}
        pendingLabel="Deleting…"
        pending={deleting}
        onConfirm={async () => {
          if (!confirmDeleteRecord) return;
          setDeleting(true);
          const result = await deleteRecord({ id: confirmDeleteRecord.id });
          setDeleting(false);
          if (!result.ok) {
            toast.error(result.error, { duration: Infinity });
          } else {
            toast.success(`Deleted ${confirmDeleteRecord.certificateName}`);
            setConfirmDeleteRecord(null);
          }
        }}
      />
    </section>
  );
}
