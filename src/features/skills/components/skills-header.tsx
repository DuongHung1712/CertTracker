import Link from "next/link";
import { ArrowLeft, ExternalLink, HelpCircle, Link2, ListChecks, Paperclip } from "lucide-react";
import { categoryLabel } from "../metrics";
import type {
  PendingSkillReview,
  RoleBenchmark,
  SkillStats,
  SkillVerificationFilter,
  SkillsWorkspaceMember,
  VerificationStatus,
} from "../types";
import { SkillMemberSwitcher } from "./skill-member-switcher";
import { KpiTile } from "@/components/data/kpi-tile";
import { MemberCode } from "@/components/status/member-code";
import { Button } from "@/components/ui/button";
import { pluralize } from "@/lib/plural";
import { cn } from "@/lib/utils";

interface PendingSkillReviewsSectionProps {
  reviews: PendingSkillReview[];
  reviewingKey?: string | null;
  onApprove: (review: PendingSkillReview) => void;
  onReturn: (review: PendingSkillReview) => void;
}

export function PendingSkillReviewsSection({
  reviews,
  reviewingKey = null,
  onApprove,
  onReturn,
}: PendingSkillReviewsSectionProps) {
  if (reviews.length === 0) return null;

  return (
    <section
      aria-label="Waiting for your review"
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold text-foreground">
          Waiting for your review ({reviews.length})
        </h2>
        <p className="text-caption text-muted-foreground">
          Level 5 requests require manager or admin endorsement.
        </p>
      </div>
      <ul className="flex flex-col divide-y divide-border">
        {reviews.map((review) => {
          const itemKey = `${review.memberId}:${review.skillId}`;
          const isPending = reviewingKey === itemKey;
          return (
            <li
              key={review.id}
              className="flex flex-col gap-3 py-3 first:pt-1 last:pb-1 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex flex-wrap items-center gap-2 text-body">
                  <Link
                    href={`/skills?memberId=${review.memberId}`}
                    className="font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  >
                    {review.memberName}
                  </Link>
                  <MemberCode code={review.memberCode} />
                  {review.teamName && (
                    <span className="text-caption text-muted-foreground">· {review.teamName}</span>
                  )}
                </div>
                <p className="text-caption font-medium text-foreground">
                  {review.skillName}
                  <span className="font-normal text-muted-foreground">
                    {" "}
                    · {categoryLabel(review.category)} · {pluralize(review.yearsOfExperience, "year")}
                  </span>
                </p>
                {review.evidenceNote && (
                  <p className="whitespace-pre-wrap text-caption text-muted-foreground">{review.evidenceNote}</p>
                )}
                {(review.evidenceFileUrl || review.evidenceUrl) && (
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-caption">
                    {review.evidenceFileUrl && (
                      <a
                        href={review.evidenceFileUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                      >
                        <Paperclip className="size-3" aria-hidden />
                        View file
                        <ExternalLink className="size-3" aria-hidden />
                      </a>
                    )}
                    {review.evidenceUrl && (
                      <a
                        href={review.evidenceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                      >
                        <Link2 className="size-3" aria-hidden />
                        Open link
                        <ExternalLink className="size-3" aria-hidden />
                      </a>
                    )}
                  </div>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  disabled={isPending}
                  onClick={() => onReturn(review)}
                >
                  Return
                  <span className="sr-only">
                    {" "}
                    {review.skillName} for {review.memberName}
                  </span>
                </Button>
                <Button
                  type="button"
                  disabled={isPending}
                  onClick={() => onApprove(review)}
                >
                  Approve
                  <span className="sr-only">
                    {" "}
                    {review.skillName} for {review.memberName}
                  </span>
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

interface SkillsHeaderProps {
  targetMember: SkillsWorkspaceMember;
  isOwnProfile: boolean;
  canEdit: boolean;
  viewerHasMemberProfile?: boolean;
  viewerMemberId?: string | null;
  directoryMembers?: SkillsWorkspaceMember[];
  stats: SkillStats;
  catalogTotal?: number;
  /** Saved ratings incl. Level 0; the empty state owns the entry point when this is 0. */
  savedSkillsCount?: number;
  benchmark: RoleBenchmark;
  pendingReviews?: PendingSkillReview[];
  reviewingKey?: string | null;
  activeStatus?: SkillVerificationFilter;
  onStatusFilterToggle?: (status: VerificationStatus) => void;
  onOpenGuide: () => void;
  onOpenBatchAssess: () => void;
  onApproveReview?: (review: PendingSkillReview) => void;
  onReturnReview?: (review: PendingSkillReview) => void;
}

/** "Team Alpha" for a bare name, the name as is when it already says Team; nothing without a team. */
function formatTeamLabel(teamName: string | null): string | null {
  if (!teamName) return null;
  return /^team\b/i.test(teamName) ? teamName : `Team ${teamName}`;
}

/** The member's summary banner, page-level actions, optional manager review queue, and interactive KPI tiles. */
export function SkillsHeader({
  targetMember,
  isOwnProfile,
  canEdit,
  viewerHasMemberProfile = false,
  viewerMemberId = null,
  directoryMembers = [],
  stats,
  catalogTotal,
  savedSkillsCount,
  benchmark,
  pendingReviews = [],
  reviewingKey = null,
  activeStatus = "all",
  onStatusFilterToggle,
  onOpenGuide,
  onOpenBatchAssess,
  onApproveReview,
  onReturnReview,
}: SkillsHeaderProps) {
  const coverageHint =
    catalogTotal !== undefined && catalogTotal > 0
      ? `${stats.totalSkills} of ${catalogTotal} skills rated`
      : "0–5 scale";
  const strongHint =
    stats.totalSkills > 0
      ? `${Math.round((stats.strongCount / stats.totalSkills) * 100)}% of rated skills`
      : undefined;
  const certifiedHint =
    stats.totalSkills > 0 ? `${stats.certifiedPercentage}% of rated skills` : undefined;
  const subtitleParts = [
    benchmark.roleName?.trim() || null,
    formatTeamLabel(benchmark.teamName),
    benchmark.experienceLevel?.trim() || null,
  ].filter((part): part is string => Boolean(part));
  const showReturnedTile = stats.returnedCount > 0 || activeStatus === "returned";

  return (
    <section aria-label="Summary" className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1.5">
          {!isOwnProfile && (
            <div className="flex flex-wrap items-center gap-3 text-caption">
              <Link
                href="/members"
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
              >
                <ArrowLeft className="size-3.5" aria-hidden />
                Back to Members
              </Link>
              {viewerHasMemberProfile && (
                <Link href="/skills" className="font-medium text-muted-foreground hover:text-foreground hover:underline">
                  View my skills
                </Link>
              )}
            </div>
          )}

          <h2 className="flex flex-wrap items-center gap-2 text-section-title text-foreground">
            <span>{targetMember.fullName}</span>
            {!isOwnProfile && <MemberCode code={targetMember.code} />}
          </h2>
          {subtitleParts.length > 0 && (
            <p className="max-w-prose text-caption text-muted-foreground">
              {subtitleParts.join(" · ")}
            </p>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {directoryMembers.length > 0 && (
            <SkillMemberSwitcher
              members={directoryMembers}
              currentMemberId={targetMember.id}
              ownMemberId={viewerMemberId}
            />
          )}
          <Button type="button" variant="outline" onClick={onOpenGuide} data-tour="skills-level-guide">
            <HelpCircle aria-hidden />
            Level guide
          </Button>
          {canEdit && (savedSkillsCount ?? stats.totalSkills) > 0 && (
            <Button type="button" onClick={onOpenBatchAssess} data-tour="skills-rate">
              <ListChecks aria-hidden />
              Rate skills
            </Button>
          )}
        </div>
      </div>

      <dl
        className={cn(
          "grid grid-cols-2 gap-3",
          showReturnedTile ? "lg:grid-cols-5" : "lg:grid-cols-4",
        )}
        data-tour="skills-summary"
      >
        <KpiTile label="Average level" value={stats.averageLevel.toFixed(1)} hint={coverageHint} />
        <KpiTile label="Level 4 or higher" value={stats.strongCount} hint={strongHint} />
        <KpiTile
          label="Certified"
          value={stats.certifiedCount}
          hint={certifiedHint}
          verified={stats.certifiedCount > 0}
          active={activeStatus === "certified"}
          onClick={onStatusFilterToggle ? () => onStatusFilterToggle("certified") : undefined}
        />
        <KpiTile
          label="Waiting for review"
          value={stats.pendingReviewCount}
          hint={isOwnProfile ? "Level 5, needs manager approval" : "Level 5, awaiting endorsement"}
          active={activeStatus === "pending_review"}
          onClick={onStatusFilterToggle ? () => onStatusFilterToggle("pending_review") : undefined}
        />
        {showReturnedTile && (
          <KpiTile
            label="Returned"
            value={stats.returnedCount}
            hint={isOwnProfile ? "Needs update" : "Returned for changes"}
            active={activeStatus === "returned"}
            onClick={onStatusFilterToggle ? () => onStatusFilterToggle("returned") : undefined}
          />
        )}
      </dl>

      {isOwnProfile && pendingReviews.length > 0 && onApproveReview && onReturnReview && (
        <PendingSkillReviewsSection
          reviews={pendingReviews}
          reviewingKey={reviewingKey}
          onApprove={onApproveReview}
          onReturn={onReturnReview}
        />
      )}
    </section>
  );
}
