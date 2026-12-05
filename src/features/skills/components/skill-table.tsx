import { Award, ExternalLink, FileText, Link2, Paperclip } from "lucide-react";
import { categoryLabel } from "../metrics";
import { LEVEL_SCALE_GUIDE } from "../schema";
import type { Skill, SkillLevel } from "../types";
import { SkillLegendPopover } from "./skill-legend-popover";
import { SkillQuickRate } from "./skill-quick-rate";
import { SkillStatus } from "./skill-status";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

interface SkillTableProps {
  skills: Skill[];
  canEdit?: boolean;
  canReview?: boolean;
  reviewingSkillId?: string | null;
  onViewDetails: (skill: Skill) => void;
  onAssess: (skill: Skill) => void;
  onQuickRate: (skillId: string, level: SkillLevel) => void;
  onApprove?: (skill: Skill) => void;
  onReturn?: (skill: Skill) => void;
}

function SkillProofCell({
  skill,
  canEdit,
  onViewDetails,
  onAssess,
}: {
  skill: Skill;
  canEdit: boolean;
  onViewDetails: (skill: Skill) => void;
  onAssess: (skill: Skill) => void;
}) {
  const primaryText =
    skill.certifiedProof?.certificateName ??
    skill.evidenceNote ??
    (skill.evidenceFileUrl ? "Uploaded evidence file" : undefined) ??
    (skill.evidenceUrl ? skill.evidenceUrl : undefined);
  const directHref =
    skill.certifiedProof?.credentialUrl ?? skill.evidenceFileUrl ?? skill.evidenceUrl;
  const attachmentCount = [
    skill.certifiedProof,
    skill.evidenceNote,
    skill.evidenceFileUrl,
    skill.evidenceUrl,
  ].filter(Boolean).length;
  const extraAttachmentCount = Math.max(0, attachmentCount - 1);

  if (!primaryText) {
    if (canEdit && skill.currentLevel > 0) {
      const emphasize = skill.currentLevel >= 4 || skill.verification === "pending_review";
      return (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`Add proof for ${skill.name}`}
          onClick={() => onAssess(skill)}
          className={cn(
            "h-7 px-2 text-caption",
            emphasize ? "text-primary hover:text-primary" : "text-muted-foreground",
          )}
        >
          + Add proof
        </Button>
      );
    }
    return <span>—</span>;
  }

  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => onViewDetails(skill)}
        aria-label={`View proof for ${skill.name}: ${primaryText}`}
        title={primaryText}
        className="inline-flex min-h-6 min-w-6 flex-1 items-center gap-1.5 rounded-xs py-0.5 text-left text-foreground/90 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        {skill.certifiedProof ? (
          <Award className="size-3.5 shrink-0 text-primary" aria-hidden />
        ) : skill.evidenceFileUrl ? (
          <Paperclip className="size-3.5 shrink-0 text-primary" aria-hidden />
        ) : skill.evidenceUrl ? (
          <Link2 className="size-3.5 shrink-0 text-primary" aria-hidden />
        ) : (
          <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        )}
        <span className="truncate">{primaryText}</span>
        {extraAttachmentCount > 0 && (
          <span
            title={`${extraAttachmentCount} more ${extraAttachmentCount === 1 ? "attachment" : "attachments"}`}
            className="shrink-0 rounded bg-muted px-1 py-0.5 text-caption font-medium tabular-nums text-muted-foreground"
          >
            +{extraAttachmentCount}
          </span>
        )}
      </button>
      {directHref && (
        <a
          href={directHref}
          target="_blank"
          rel="noreferrer"
          aria-label={`Open external proof for ${skill.name}`}
          title="Open proof in new tab"
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-muted hover:text-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <ExternalLink className="size-3.5" aria-hidden />
        </a>
      )}
    </div>
  );
}

export function SkillTable({
  skills,
  canEdit = true,
  canReview = false,
  reviewingSkillId = null,
  onViewDetails,
  onAssess,
  onQuickRate,
  onApprove,
  onReturn,
}: SkillTableProps) {
  return (
    <TooltipProvider delay={300}>
      <div className="rounded-lg border border-border bg-card">
        <Table className="text-table">
          <TableHeader>
            <TableRow>
              <TableHead>Skill</TableHead>
              <TableHead>
                <span className="inline-flex items-center gap-1">
                  {canEdit ? "Your level" : "Level"}
                  <SkillLegendPopover align="start" />
                </span>
              </TableHead>
              <TableHead>Exp.</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Proof</TableHead>
              <TableHead className="text-right">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {skills.map((skill) => {
              const showReviewActions = canReview && skill.verification === "pending_review";
              const reviewPending = reviewingSkillId === skill.id;
              const trimmedReviewNote =
                skill.verification === "returned" ? skill.reviewNote?.trim() || undefined : undefined;
              return (
                <TableRow key={skill.id}>
                  <TableCell className="max-w-48 xl:max-w-64">
                    <button
                      type="button"
                      onClick={() => onViewDetails(skill)}
                      className="block min-h-6 min-w-6 max-w-full truncate rounded-xs py-0.5 text-left font-medium text-foreground hover:underline focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                    >
                      {skill.name}
                    </button>
                    <span className="text-caption text-muted-foreground">{categoryLabel(skill.category)}</span>
                  </TableCell>
                  <TableCell>
                    {canEdit ? (
                      <SkillQuickRate
                        skillName={skill.name}
                        currentLevel={skill.currentLevel}
                        onRate={(level) => onQuickRate(skill.id, level)}
                      />
                    ) : (
                      <span className="whitespace-nowrap font-medium text-foreground">
                        {skill.currentLevel} · {LEVEL_SCALE_GUIDE[skill.currentLevel].title}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">
                    {skill.yearsOfExperience > 0 ? `${skill.yearsOfExperience}y` : "—"}
                  </TableCell>
                  <TableCell className="max-w-44">
                    <SkillStatus status={skill.verification} title={trimmedReviewNote} />
                    {trimmedReviewNote && (
                      <span
                        title={trimmedReviewNote}
                        className="block truncate text-caption text-muted-foreground"
                      >
                        {trimmedReviewNote}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="max-w-40 xl:max-w-56 text-muted-foreground">
                    <SkillProofCell
                      skill={skill}
                      canEdit={canEdit}
                      onViewDetails={onViewDetails}
                      onAssess={onAssess}
                    />
                  </TableCell>
                  <TableCell className="text-right">
                    {canEdit ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-tour="skills-edit"
                        aria-label={`Edit ${skill.name}`}
                        onClick={() => onAssess(skill)}
                      >
                        Edit
                      </Button>
                    ) : showReviewActions ? (
                      <div className="inline-flex items-center justify-end gap-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={reviewPending}
                          onClick={() => onReturn?.(skill)}
                        >
                          Return<span className="sr-only"> {skill.name}</span>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={reviewPending}
                          onClick={() => onApprove?.(skill)}
                        >
                          Approve<span className="sr-only"> {skill.name}</span>
                        </Button>
                      </div>
                    ) : null}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </TooltipProvider>
  );
}
