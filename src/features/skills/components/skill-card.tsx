import { Award, Link2, Paperclip } from "lucide-react";
import { categoryLabel } from "../metrics";
import { LEVEL_SCALE_GUIDE } from "../schema";
import type { Skill, SkillLevel } from "../types";
import { SkillLegendPopover } from "./skill-legend-popover";
import { SkillQuickRate } from "./skill-quick-rate";
import { SkillStatus } from "./skill-status";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { pluralize } from "@/lib/plural";
import { cn } from "@/lib/utils";

interface SkillCardProps {
  skill: Skill;
  canEdit?: boolean;
  canReview?: boolean;
  reviewPending?: boolean;
  onViewDetails: (skill: Skill) => void;
  onAssess: (skill: Skill) => void;
  onQuickRate: (skillId: string, level: SkillLevel) => void;
  onApprove?: (skill: Skill) => void;
  onReturn?: (skill: Skill) => void;
}

export function SkillCard({
  skill,
  canEdit = true,
  canReview = false,
  reviewPending = false,
  onViewDetails,
  onAssess,
  onQuickRate,
  onApprove,
  onReturn,
}: SkillCardProps) {
  const proof =
    skill.certifiedProof?.certificateName ??
    skill.evidenceNote ??
    (skill.evidenceFileUrl ? "Uploaded evidence file" : undefined) ??
    skill.evidenceUrl;
  const showReviewActions = canReview && skill.verification === "pending_review";
  const trimmedReviewNote =
    skill.verification === "returned" ? skill.reviewNote?.trim() || undefined : undefined;
  const emphasizeAddProof = skill.currentLevel >= 4 || skill.verification === "pending_review";

  return (
    <article
      data-slot="vault-card"
      data-verified={skill.verification === "certified" ? "true" : undefined}
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 transition-colors hover:border-foreground/30"
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 text-body font-semibold text-foreground">
          <button
            type="button"
            onClick={() => onViewDetails(skill)}
            className="rounded-xs text-left hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            {skill.name}
          </button>
        </h3>
        <SkillStatus status={skill.verification} title={trimmedReviewNote} className="shrink-0 pt-0.5" />
      </div>

      {skill.description && (
        <p className="line-clamp-2 text-caption text-muted-foreground">{skill.description}</p>
      )}

      {trimmedReviewNote && (
        <p className="rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-1.5 text-caption text-destructive">
          {trimmedReviewNote}
        </p>
      )}

      <div className="mt-auto flex flex-col gap-2 rounded-md bg-muted/50 p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-caption font-medium text-foreground">
            Level {skill.currentLevel} · {LEVEL_SCALE_GUIDE[skill.currentLevel].title}
          </p>
          <SkillLegendPopover align="end" />
        </div>
        {canEdit ? (
          <TooltipProvider delay={300}>
            <SkillQuickRate
              skillName={skill.name}
              currentLevel={skill.currentLevel}
              onRate={(level) => onQuickRate(skill.id, level)}
            />
          </TooltipProvider>
        ) : (
          <p className="text-caption text-muted-foreground">{LEVEL_SCALE_GUIDE[skill.currentLevel].summary}</p>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
        <div className="flex min-w-0 flex-col text-caption text-muted-foreground">
          {proof ? (
            <button
              type="button"
              onClick={() => onViewDetails(skill)}
              title={proof}
              className="flex min-w-0 items-center gap-1 rounded-xs text-left text-foreground hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {skill.certifiedProof ? (
                <Award className="size-3.5 shrink-0 text-primary" aria-hidden />
              ) : skill.evidenceFileUrl ? (
                <Paperclip className="size-3.5 shrink-0 text-primary" aria-hidden />
              ) : skill.evidenceUrl ? (
                <Link2 className="size-3.5 shrink-0 text-primary" aria-hidden />
              ) : null}
              <span className="truncate">{proof}</span>
            </button>
          ) : canEdit && skill.currentLevel > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Add proof for ${skill.name}`}
              onClick={() => onAssess(skill)}
              className={cn(
                "h-6 w-fit px-1.5 text-caption",
                emphasizeAddProof ? "text-primary hover:text-primary" : "text-muted-foreground",
              )}
            >
              + Add proof
            </Button>
          ) : null}
          <span>
            {categoryLabel(skill.category)} · {pluralize(skill.yearsOfExperience, "year")}
          </span>
        </div>

        {canEdit ? (
          <Button
            type="button"
            variant="outline"
            className="shrink-0"
            data-tour="skills-edit"
            aria-label={`Edit ${skill.name}`}
            onClick={() => onAssess(skill)}
          >
            Edit
          </Button>
        ) : showReviewActions ? (
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              disabled={reviewPending}
              onClick={() => onReturn?.(skill)}
            >
              Return<span className="sr-only"> {skill.name}</span>
            </Button>
            <Button
              type="button"
              disabled={reviewPending}
              onClick={() => onApprove?.(skill)}
            >
              Approve<span className="sr-only"> {skill.name}</span>
            </Button>
          </div>
        ) : null}
      </div>
    </article>
  );
}
