import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/app-shell/page-header";
import { EmptyState } from "@/components/data/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { getCurrentUser } from "@/features/auth/queries";
import { SkillMemberSwitcher } from "@/features/skills/components/skill-member-switcher";
import { UnlinkedPendingReviews } from "@/features/skills/components/skill-review-dialog";
import { SkillsRealtime } from "@/features/skills/components/skills-realtime";
import { SkillsView } from "@/features/skills/components/skills-view";
import { TourReplayButton } from "@/features/tour/components/tour-replay-button";
import { listPendingSkillReviews, listSkillDirectoryMembers, loadSkillsWorkspace } from "@/features/skills/queries";

import type { SkillVerificationFilter } from "@/features/skills/types";

const SKILLS_DESCRIPTION = "Rate skills from 1 to 5 (0 is the default) and back them up with certificates, files, or links.";
const VALID_STATUS_FILTERS = new Set<SkillVerificationFilter>([
  "all",
  "certified",
  "pending_review",
  "returned",
  "self_assessed",
]);

function parseStatusFilter(raw: string | string[] | undefined): SkillVerificationFilter {
  const value = (Array.isArray(raw) ? raw[0] : raw)?.trim();
  if (value && VALID_STATUS_FILTERS.has(value as SkillVerificationFilter)) {
    return value as SkillVerificationFilter;
  }
  return "all";
}

export default async function SkillsPage({
  searchParams,
}: {
  searchParams: Promise<{ memberId?: string | string[]; tour?: string | string[]; status?: string | string[] }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const resolvedParams = await searchParams;
  const rawMemberId = resolvedParams?.memberId;
  const requestedMemberId = (Array.isArray(rawMemberId) ? rawMemberId[0] : rawMemberId)?.trim() || null;
  const rawTour = resolvedParams?.tour;
  const forceTour = (Array.isArray(rawTour) ? rawTour[0] : rawTour) === "1";
  const initialStatus = parseStatusFilter(resolvedParams?.status);

  if (user.role === "member" && requestedMemberId && requestedMemberId !== user.memberId) {
    redirect("/skills");
  }

  const isManagerOrAdmin = user.role === "admin" || user.role === "manager";

  if (!user.memberId && !requestedMemberId) {
    if (isManagerOrAdmin) {
      const [pendingReviews, directoryMembers] = await Promise.all([
        listPendingSkillReviews(null),
        listSkillDirectoryMembers(),
      ]);
      return (
        <div className="flex min-w-0 flex-col gap-6">
          <PageHeader
            title="Skill reviews"
            description="Review Level 5 requests or inspect any team member's skill profile."
            actions={<SkillMemberSwitcher members={directoryMembers} />}
          />
          <SkillsRealtime />
          <UnlinkedPendingReviews initialReviews={pendingReviews} />
          <EmptyState
            title="Choose a member in Members to view their skills"
            description="Your account is not linked to a member profile yet. Pick a member above or open Members to inspect or review a team member."
            action={
              <Link href="/members" className={buttonVariants({ size: "sm" })}>
                Open Members
              </Link>
            }
          />
        </div>
      );
    }

    return (
      <div className="flex min-w-0 flex-col gap-6">
        <PageHeader title="My skills" description={SKILLS_DESCRIPTION} />
        <EmptyState
          title="Your account is not linked to a member"
          description="Ask your admin to link your account to a member so your skills show here."
        />
      </div>
    );
  }

  const [workspace, directoryMembers] = await Promise.all([
    loadSkillsWorkspace({
      viewer: { role: user.role, memberId: user.memberId },
      targetMemberId: requestedMemberId || null,
    }),
    isManagerOrAdmin ? listSkillDirectoryMembers() : Promise.resolve([]),
  ]);

  if (workspace.status === "not_found") {
    const backHref = user.role === "member" ? "/dashboard" : "/members";
    const backLabel = user.role === "member" ? "Back to Dashboard" : "Back to Members";
    return (
      <div className="flex min-w-0 flex-col gap-6">
        <PageHeader title="Skills" description="Member skill profile." />
        <EmptyState
          title="Member not found"
          description="This member does not exist or is outside your scope."
          action={
            <Link href={backHref} className={buttonVariants({ variant: "outline", size: "sm" })}>
              {backLabel}
            </Link>
          }
        />
      </div>
    );
  }

  // The tour teaches rating one's own skills; a manager looking at someone else gets none.
  const ownTour = workspace.isOwnProfile && workspace.canEdit;

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageHeader
        title={workspace.isOwnProfile ? "My skills" : `Skills · ${workspace.targetMember.fullName}`}
        description={
          workspace.isOwnProfile
            ? SKILLS_DESCRIPTION
            : "Review ratings, verified certificates, and Level 5 requests."
        }
        actions={ownTour ? <TourReplayButton href="/skills?tour=1" label="Skills page tour" target="skills-tour" /> : undefined}
      />
      <SkillsRealtime />
      <SkillsView
        workspace={workspace}
        viewerHasMemberProfile={Boolean(user.memberId)}
        viewerMemberId={user.memberId}
        directoryMembers={directoryMembers}
        tourAutoStart={ownTour && (!user.toursSeen.includes("my-skills") || forceTour)}
        initialStatus={initialStatus}
      />
    </div>
  );
}
