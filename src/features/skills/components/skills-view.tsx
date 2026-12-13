"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, LayoutGrid, Table } from "lucide-react";
import { toast } from "sonner";
import {
  batchSaveSkillAssessments,
  quickRateSkill,
  removeMemberSkill,
  removeSkillEvidence,
  reviewMemberSkill,
  saveSkillAssessment,
  uploadSkillEvidence,
} from "../actions";
import { calculateSkillStats, filterSkills, getCategoryCounts, keepRowOrder, rateSkill, sortSkills } from "../metrics";
import { LEVEL_SCALE_GUIDE, SKILL_CATEGORIES } from "../schema";
import type {
  PendingSkillReview,
  Skill,
  SkillCategory,
  SkillLevel,
  SkillSortOption,
  SkillVerificationFilter,
  SkillsWorkspaceData,
} from "../types";
import { SkillAssessmentDialog, type SkillAssessmentUpdate } from "./skill-assessment-dialog";
import { SkillBatchAssessDialog } from "./skill-batch-assess-dialog";
import { SkillCard } from "./skill-card";
import { SkillDetailDialog } from "./skill-detail-dialog";
import { SkillLevelGuide } from "./skill-level-guide";
import { SkillReviewDialog, type SkillReviewTarget } from "./skill-review-dialog";
import { SKILL_STATUS_LABEL } from "./skill-status";
import { SkillsHeader } from "./skills-header";
import { SkillTable } from "./skill-table";
import { useScrollableTabs } from "@/hooks/use-scrollable-tabs";
import { ProductTour } from "@/features/tour/components/product-tour";
import { mySkillsTourSteps } from "@/features/tour/steps";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState } from "@/components/data/empty-state";
import { FilterBar } from "@/components/data/filter-bar";
import { OptionSelect, type SelectOption } from "@/components/option-select";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { todayVn } from "@/lib/dates";
import { pluralize } from "@/lib/plural";
import { cn } from "@/lib/utils";

const STATUS_OPTIONS: SelectOption[] = [
  { id: "all", name: "All statuses" },
  { id: "certified", name: SKILL_STATUS_LABEL.certified },
  { id: "pending_review", name: SKILL_STATUS_LABEL.pending_review },
  { id: "returned", name: SKILL_STATUS_LABEL.returned },
  { id: "self_assessed", name: SKILL_STATUS_LABEL.self_assessed },
];

const SORT_OPTIONS: SelectOption[] = [
  { id: "level-desc", name: "Highest level first" },
  { id: "level-asc", name: "Lowest level first" },
  { id: "name-asc", name: "Name A–Z" },
  { id: "recent", name: "Recently rated" },
];

const VIEW_MODES = [
  { mode: "grid", label: "Card view", icon: LayoutGrid },
  { mode: "table", label: "Table view", icon: Table },
] as const;

const SAVE_CONNECTION_ERROR = "Could not save. Check your connection and try again.";
const BATCH_SAVE_CHUNK_SIZE = 150;

function levelToast(skill: Skill, level: SkillLevel) {
  toast.success(
    level === 5
      ? `${skill.name} set to level 5, waiting for manager review`
      : `${skill.name} set to level ${level} (${LEVEL_SCALE_GUIDE[level].title})`,
  );
}

export interface SkillsViewProps {
  workspace: Extract<SkillsWorkspaceData, { status: "ok" }>;
  viewerHasMemberProfile?: boolean;
  viewerMemberId?: string | null;
  directoryMembers?: Array<{ id: string; code: string; fullName: string; teamName: string | null }>;
  /** Own profile, first visit or `?tour=1`: the page decides, this view knows which steps have targets. */
  tourAutoStart?: boolean;
  /** Optional initial verification status filter from `?status=` query param (e.g. `returned`). */
  initialStatus?: SkillVerificationFilter;
}

export function SkillsView({
  workspace,
  viewerHasMemberProfile = false,
  viewerMemberId = null,
  directoryMembers = [],
  tourAutoStart = false,
  initialStatus = "all",
}: SkillsViewProps) {
  const [catalogSkills, setCatalogSkills] = React.useState<Skill[]>(workspace.catalogSkills);
  const [prevWorkspaceCatalog, setPrevWorkspaceCatalog] = React.useState(workspace.catalogSkills);
  const [pendingReviews, setPendingReviews] = React.useState<PendingSkillReview[]>(workspace.pendingReviews);
  const [prevWorkspacePending, setPrevWorkspacePending] = React.useState(workspace.pendingReviews);

  if (workspace.catalogSkills !== prevWorkspaceCatalog) {
    setPrevWorkspaceCatalog(workspace.catalogSkills);
    setCatalogSkills(workspace.catalogSkills);
  }

  if (workspace.pendingReviews !== prevWorkspacePending) {
    setPrevWorkspacePending(workspace.pendingReviews);
    setPendingReviews(workspace.pendingReviews);
  }

  const [category, setCategory] = React.useState<"all" | SkillCategory>("all");
  const [status, setStatus] = React.useState<SkillVerificationFilter>(initialStatus);
  const [prevInitialStatus, setPrevInitialStatus] = React.useState(initialStatus);
  if (initialStatus !== prevInitialStatus) {
    setPrevInitialStatus(initialStatus);
    setStatus(initialStatus);
  }
  const [query, setQuery] = React.useState("");
  const [sortBy, setSortBy] = React.useState<SkillSortOption>("level-desc");
  const [viewMode, setViewMode] = React.useState<"grid" | "table">("table");

  const [guideOpen, setGuideOpen] = React.useState(false);
  const [batchOpen, setBatchOpen] = React.useState(false);
  const [detailSkillId, setDetailSkillId] = React.useState<string | null>(null);
  const [assessSkill, setAssessSkill] = React.useState<Skill | null>(null);
  const [pendingQuickRate, setPendingQuickRate] = React.useState<{ skill: Skill; level: SkillLevel } | null>(null);
  const [returnTarget, setReturnTarget] = React.useState<SkillReviewTarget | null>(null);
  const [reviewingKey, setReviewingKey] = React.useState<string | null>(null);
  const quickRateSeqRef = React.useRef<Map<string, number>>(new Map());

  const detailSkill = React.useMemo(
    () => (detailSkillId ? (catalogSkills.find((s) => s.id === detailSkillId) ?? null) : null),
    [catalogSkills, detailSkillId],
  );

  const mySkills = React.useMemo(() => catalogSkills.filter((s) => s.isSaved), [catalogSkills]);
  const allCategoryCounts = React.useMemo(() => getCategoryCounts(mySkills), [mySkills]);
  const filteredForTabs = React.useMemo(
    () => filterSkills(mySkills, { category: "all", verification: status, query }),
    [mySkills, status, query],
  );
  const categoryCounts = React.useMemo(() => getCategoryCounts(filteredForTabs), [filteredForTabs]);
  const stats = React.useMemo(() => calculateSkillStats(mySkills), [mySkills]);
  const filteredSkills = React.useMemo(
    () => filterSkills(mySkills, { category, verification: status, query }),
    [mySkills, category, status, query],
  );
  const orderKey = `${category}|${status}|${query}|${sortBy}`;
  const [rowOrder, setRowOrder] = React.useState(() => ({
    key: orderKey,
    ids: sortSkills(filteredSkills, sortBy).map((s) => s.id),
  }));
  const keptRows = React.useMemo(
    () => (rowOrder.key === orderKey ? keepRowOrder(rowOrder.ids, filteredSkills, mySkills) : null),
    [rowOrder, orderKey, filteredSkills, mySkills],
  );
  const visibleSkills = React.useMemo(() => keptRows ?? sortSkills(filteredSkills, sortBy), [keptRows, filteredSkills, sortBy]);
  if (!keptRows) setRowOrder({ key: orderKey, ids: visibleSkills.map((s) => s.id) });

  async function executeQuickRate(skill: Skill, level: SkillLevel) {
    const skillId = skill.id;
    const seq = (quickRateSeqRef.current.get(skillId) ?? 0) + 1;
    quickRateSeqRef.current.set(skillId, seq);

    const previousSkill = skill;
    const updatedSkill: Skill = { ...rateSkill(skill, level, todayVn()), isSaved: true };
    setCatalogSkills((prev) => prev.map((s) => (s.id === skillId ? updatedSkill : s)));

    try {
      const result = await quickRateSkill({ skillId, level });
      if (quickRateSeqRef.current.get(skillId) !== seq) return;
      if (!result.ok) {
        setCatalogSkills((prev) => prev.map((s) => (s.id === skillId ? previousSkill : s)));
        toast.error(result.error, { duration: Infinity });
        return;
      }
      levelToast(skill, level);
    } catch {
      if (quickRateSeqRef.current.get(skillId) !== seq) return;
      setCatalogSkills((prev) => prev.map((s) => (s.id === skillId ? previousSkill : s)));
      toast.error(SAVE_CONNECTION_ERROR, { duration: Infinity });
    }
  }

  async function handleQuickRate(skillId: string, level: SkillLevel) {
    if (!workspace.canEdit) return;
    const skill = catalogSkills.find((s) => s.id === skillId);
    if (!skill) return;
    if (skill.isSaved && level === skill.currentLevel) return;

    if (
      (skill.verification === "certified" || skill.verification === "pending_review") &&
      level !== skill.currentLevel
    ) {
      setPendingQuickRate({ skill, level });
      return;
    }

    await executeQuickRate(skill, level);
  }

  async function handleSaveAssessment({
    skillId,
    newLevel,
    yearsOfExperience,
    evidenceNote,
    evidenceUrl,
    evidenceFile,
    removeEvidenceFile,
  }: SkillAssessmentUpdate): Promise<boolean> {
    if (!workspace.canEdit) return false;
    const skill = catalogSkills.find((s) => s.id === skillId);
    if (!skill) return false;

    try {
      const result = await saveSkillAssessment({
        skillId,
        newLevel,
        yearsOfExperience,
        evidenceNote: evidenceNote || null,
        evidenceUrl: evidenceUrl || null,
      });
      if (!result.ok) {
        toast.error(result.error, { duration: Infinity });
        return false;
      }

      const ratedSkill: Skill = {
        ...rateSkill(skill, newLevel, todayVn()),
        yearsOfExperience,
        evidenceNote: evidenceNote || undefined,
        evidenceUrl: evidenceUrl || undefined,
        isSaved: true,
      };
      // The rating is committed: reflect it now so a failed file step cannot leave the UI stale.
      setCatalogSkills((prev) => prev.map((s) => (s.id === skillId ? ratedSkill : s)));

      let nextEvidenceFileUrl = skill.evidenceFileUrl;
      if (evidenceFile) {
        const formData = new FormData();
        formData.set("skillId", skillId);
        formData.set("file", evidenceFile);
        const uploadRes = await uploadSkillEvidence(formData);
        if (!uploadRes.ok) {
          toast.error(`Rating saved, but the file upload failed: ${uploadRes.error}`, { duration: Infinity });
          return false;
        }
        nextEvidenceFileUrl = uploadRes.data.evidenceFileUrl;
      } else if (removeEvidenceFile && skill.evidenceFileUrl) {
        const removeRes = await removeSkillEvidence({ skillId });
        if (!removeRes.ok) {
          toast.error(`Rating saved, but removing the file failed: ${removeRes.error}`, { duration: Infinity });
          return false;
        }
        nextEvidenceFileUrl = undefined;
      }

      const updatedSkill: Skill = { ...ratedSkill, evidenceFileUrl: nextEvidenceFileUrl };
      setCatalogSkills((prev) => prev.map((s) => (s.id === skillId ? updatedSkill : s)));
      levelToast(skill, newLevel);
      return true;
    } catch {
      toast.error(SAVE_CONNECTION_ERROR, { duration: Infinity });
      return false;
    }
  }

  async function handleRemoveSkill(skillId: string): Promise<boolean> {
    if (!workspace.canEdit) return false;
    const skill = catalogSkills.find((s) => s.id === skillId);
    if (!skill) return false;

    try {
      const result = await removeMemberSkill({ skillId });
      if (!result.ok) {
        toast.error(result.error, { duration: Infinity });
        return false;
      }

      const resetSkill: Skill = {
        ...skill,
        currentLevel: 0,
        verification: "self_assessed",
        yearsOfExperience: 0,
        lastEvaluatedAt: "",
        evidenceNote: undefined,
        evidenceUrl: undefined,
        evidenceFileUrl: undefined,
        reviewNote: undefined,
        reviewedByName: undefined,
        reviewedAt: undefined,
        isSaved: false,
      };
      setCatalogSkills((prev) => prev.map((s) => (s.id === skillId ? resetSkill : s)));
      setDetailSkillId((prev) => (prev === skillId ? null : prev));
      toast.success(`Removed ${skill.name} from your skills`);
      return true;
    } catch {
      toast.error(SAVE_CONNECTION_ERROR, { duration: Infinity });
      return false;
    }
  }

  async function handleBatchSave(changedSkills: Skill[]): Promise<boolean> {
    if (!workspace.canEdit || changedSkills.length === 0) return false;

    const savedSkills: Skill[] = [];
    // Chunks already committed stay reflected in the UI even when a later chunk fails.
    const applySaved = () => {
      if (savedSkills.length === 0) return;
      const byId = new Map(savedSkills.map((s) => [s.id, { ...s, isSaved: true }]));
      setCatalogSkills((prev) => prev.map((s) => byId.get(s.id) ?? s));
    };
    try {
      for (let i = 0; i < changedSkills.length; i += BATCH_SAVE_CHUNK_SIZE) {
        const chunk = changedSkills.slice(i, i + BATCH_SAVE_CHUNK_SIZE);
        const result = await batchSaveSkillAssessments({
          items: chunk.map((s) => ({ skillId: s.id, level: s.currentLevel })),
        });
        if (!result.ok) {
          applySaved();
          toast.error(result.error, { duration: Infinity });
          return false;
        }
        savedSkills.push(...chunk);
      }

      applySaved();
      toast.success(`Saved ${pluralize(savedSkills.length, "skill rating")}`);
      return true;
    } catch {
      applySaved();
      toast.error(SAVE_CONNECTION_ERROR, { duration: Infinity });
      return false;
    }
  }

  async function submitReview({
    memberId,
    skillId,
    skillName,
    decision,
    note,
  }: {
    memberId: string;
    skillId: string;
    skillName: string;
    decision: "approve" | "return";
    note?: string;
  }): Promise<boolean> {
    const key = `${memberId}:${skillId}`;
    setReviewingKey(key);
    try {
      const result = await reviewMemberSkill({ memberId, skillId, decision, note });
      if (!result.ok) {
        toast.error(result.error, { duration: Infinity });
        return false;
      }

      setPendingReviews((prev) =>
        prev.filter((item) => !(item.memberId === memberId && item.skillId === skillId)),
      );

      if (memberId === workspace.targetMember.id) {
        setCatalogSkills((prev) =>
          prev.map((s) => {
            if (s.id !== skillId) return s;
            if (decision === "approve") {
              return { ...s, verification: "certified", reviewNote: undefined };
            }
            return { ...s, currentLevel: 4, verification: "returned", reviewNote: note };
          }),
        );
      }

      toast.success(
        decision === "approve"
          ? `Approved ${skillName} at Level 5`
          : `Returned ${skillName} for changes`,
      );
      return true;
    } catch {
      toast.error("Could not save the review. Check your connection and try again.", { duration: Infinity });
      return false;
    } finally {
      setReviewingKey(null);
    }
  }

  function handleApproveSkill(skill: Skill) {
    void submitReview({
      memberId: workspace.targetMember.id,
      skillId: skill.id,
      skillName: skill.name,
      decision: "approve",
    });
  }

  function handleOpenReturnForSkill(skill: Skill) {
    setReturnTarget({
      memberId: workspace.targetMember.id,
      memberName: workspace.targetMember.fullName,
      skillId: skill.id,
      skillName: skill.name,
    });
  }

  function clearFilters() {
    setCategory("all");
    setStatus("all");
    setQuery("");
  }

  const hasRatedSkills = mySkills.length > 0;
  const tourSteps = React.useMemo(() => mySkillsTourSteps(hasRatedSkills), [hasRatedSkills]);
  const {
    tabsListRef,
    canScrollLeft: canScrollTabsLeft,
    canScrollRight: canScrollTabsRight,
    updateScrollState: updateTabsScrollState,
    scrollTabs: scrollCategoryTabs,
    registerTab,
  } = useScrollableTabs({
    activeValue: category,
    enabled: hasRatedSkills,
  });

  const hasActiveFilters = category !== "all" || status !== "all" || query.trim() !== "";
  const visibleCategories = SKILL_CATEGORIES.filter((c) => allCategoryCounts[c.id]);
  const reviewingSkillId =
    reviewingKey && reviewingKey.startsWith(`${workspace.targetMember.id}:`)
      ? reviewingKey.slice(workspace.targetMember.id.length + 1)
      : null;

  return (
    <div className="flex min-w-0 flex-col gap-8">
      {/* Mounted only while it should run: after Done the refreshed page turns it off. */}
      {tourAutoStart && <ProductTour tour="my-skills" steps={tourSteps} autoStart />}
      <SkillsHeader
        targetMember={workspace.targetMember}
        isOwnProfile={workspace.isOwnProfile}
        canEdit={workspace.canEdit}
        viewerHasMemberProfile={viewerHasMemberProfile}
        viewerMemberId={viewerMemberId}
        directoryMembers={directoryMembers}
        stats={stats}
        catalogTotal={catalogSkills.length}
        savedSkillsCount={mySkills.length}
        benchmark={workspace.benchmark}
        pendingReviews={pendingReviews}
        reviewingKey={reviewingKey}
        activeStatus={status}
        onStatusFilterToggle={(next) => setStatus((prev) => (prev === next ? "all" : next))}
        onOpenGuide={() => setGuideOpen(true)}
        onOpenBatchAssess={() => setBatchOpen(true)}
        onApproveReview={(review) => {
          void submitReview({
            memberId: review.memberId,
            skillId: review.skillId,
            skillName: review.skillName,
            decision: "approve",
          });
        }}
        onReturnReview={(review) => {
          setReturnTarget({
            memberId: review.memberId,
            memberName: review.memberName,
            skillId: review.skillId,
            skillName: review.skillName,
          });
        }}
      />

      <section aria-label="Skills" className="flex flex-col gap-4">
        {mySkills.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-card">
            <EmptyState
              title="No skills rated yet"
              description={
                workspace.canEdit
                  ? "Rate the skills you use to build your profile and link certificates for certified status."
                  : `${workspace.targetMember.fullName} has not rated any skills yet.`
              }
              action={
                workspace.canEdit ? (
                  <Button type="button" onClick={() => setBatchOpen(true)} data-tour="skills-rate">
                    Start rating skills
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <>
            <div className="relative flex items-center">
              {canScrollTabsLeft && (
                <button
                  type="button"
                  aria-label="Scroll categories left"
                  onClick={() => scrollCategoryTabs("left")}
                  className="absolute left-0 z-10 flex h-full cursor-pointer items-center bg-gradient-to-r from-background via-background/95 to-transparent pr-3 pl-0.5 text-muted-foreground transition-colors hover:text-foreground"
                >
                  <ChevronLeft aria-hidden className="size-4" />
                </button>
              )}
              <Tabs
                value={category}
                onValueChange={(value) => setCategory(value as "all" | SkillCategory)}
                className="w-full min-w-0"
              >
                <TabsList
                  ref={tabsListRef}
                  variant="line"
                  onScroll={updateTabsScrollState}
                  className="flex h-auto w-full flex-nowrap items-center justify-start gap-1 overflow-x-auto border-b border-border p-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden group-data-horizontal/tabs:h-auto"
                >
                  <TabsTrigger
                    ref={registerTab("all")}
                    value="all"
                    className="h-auto shrink-0 flex-none py-1.5 whitespace-nowrap group-data-horizontal/tabs:after:bottom-0"
                  >
                    All skills
                    <span
                      className={cn(
                        "ml-1.5 rounded-full px-1.5 text-caption tabular-nums",
                        category === "all"
                          ? "bg-primary/10 text-primary"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      {categoryCounts.all ?? 0}
                    </span>
                  </TabsTrigger>
                  {visibleCategories.map((c) => (
                    <TabsTrigger
                      key={c.id}
                      ref={registerTab(c.id)}
                      value={c.id}
                      className="h-auto shrink-0 flex-none py-1.5 whitespace-nowrap group-data-horizontal/tabs:after:bottom-0"
                    >
                      {c.label}
                      <span
                        className={cn(
                          "ml-1.5 rounded-full px-1.5 text-caption tabular-nums",
                          category === c.id
                            ? "bg-primary/10 text-primary"
                            : "bg-muted text-muted-foreground",
                        )}
                      >
                        {categoryCounts[c.id] ?? 0}
                      </span>
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
              {canScrollTabsRight && (
                <button
                  type="button"
                  aria-label="Scroll categories right"
                  onClick={() => scrollCategoryTabs("right")}
                  className="absolute right-0 z-10 flex h-full cursor-pointer items-center bg-gradient-to-l from-background via-background/95 to-transparent pl-3 pr-0.5 text-muted-foreground transition-colors hover:text-foreground"
                >
                  <ChevronRight aria-hidden className="size-4" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <FilterBar
                search={query}
                onSearchChange={setQuery}
                searchPlaceholder="Search name, description, certificate…"
                hasActiveFilters={hasActiveFilters}
                onClear={clearFilters}
              >
                <div>
                  <OptionSelect
                    id="skills-status"
                    value={status}
                    onChange={(value) => setStatus(value as SkillVerificationFilter)}
                    options={STATUS_OPTIONS}
                    placeholder="Status"
                  />
                </div>
                <div className="w-44">
                  <OptionSelect
                    id="skills-sort"
                    value={sortBy}
                    onChange={(value) => setSortBy(value as SkillSortOption)}
                    options={SORT_OPTIONS}
                    placeholder="Sort"
                  />
                </div>
              </FilterBar>

              <div role="group" aria-label="View" className="inline-flex rounded-md border border-border bg-muted p-0.5">
                {VIEW_MODES.map(({ mode, label, icon: Icon }) => (
                  <button
                    key={mode}
                    type="button"
                    aria-label={label}
                    aria-pressed={viewMode === mode}
                    onClick={() => setViewMode(mode)}
                    className={cn(
                      "inline-flex size-9 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:size-7",
                      viewMode === mode && "bg-card text-foreground",
                    )}
                  >
                    <Icon className="size-3.5" aria-hidden />
                  </button>
                ))}
              </div>
            </div>

            {visibleSkills.length === 0 ? (
              <EmptyState
                title="No skills match these filters"
                description="Try another category or status, or clear the search."
              />
            ) : viewMode === "grid" ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {visibleSkills.map((skill) => (
                  <SkillCard
                    key={skill.id}
                    skill={skill}
                    canEdit={workspace.canEdit}
                    canReview={workspace.canReview}
                    reviewPending={reviewingSkillId === skill.id}
                    onViewDetails={(s) => setDetailSkillId(s.id)}
                    onAssess={setAssessSkill}
                    onQuickRate={handleQuickRate}
                    onApprove={handleApproveSkill}
                    onReturn={handleOpenReturnForSkill}
                  />
                ))}
              </div>
            ) : (
              <SkillTable
                skills={visibleSkills}
                canEdit={workspace.canEdit}
                canReview={workspace.canReview}
                reviewingSkillId={reviewingSkillId}
                onViewDetails={(s) => setDetailSkillId(s.id)}
                onAssess={setAssessSkill}
                onQuickRate={handleQuickRate}
                onApprove={handleApproveSkill}
                onReturn={handleOpenReturnForSkill}
              />
            )}
          </>
        )}
      </section>

      <SkillLevelGuide open={guideOpen} onOpenChange={setGuideOpen} />

      {workspace.canEdit && (
        <>
          <SkillBatchAssessDialog
            open={batchOpen}
            onOpenChange={setBatchOpen}
            skills={catalogSkills}
            onSave={handleBatchSave}
          />
          <SkillAssessmentDialog
            skill={assessSkill}
            onOpenChange={(open) => !open && setAssessSkill(null)}
            onSave={handleSaveAssessment}
            onRemove={handleRemoveSkill}
          />
          <ConfirmDialog
            open={pendingQuickRate !== null}
            onOpenChange={(open) => {
              if (!open) setPendingQuickRate(null);
            }}
            title={
              pendingQuickRate
                ? `Change ${pendingQuickRate.skill.name} to Level ${pendingQuickRate.level}?`
                : "Change skill level?"
            }
            description={
              pendingQuickRate?.skill.verification === "pending_review"
                ? "Changing this level will cancel your pending Level 5 review and revert the skill to self-rated."
                : pendingQuickRate?.level === 5
                  ? "Changing this certified skill to Level 5 will submit it for manager review."
                  : "Changing this level will revert your certified status to self-rated."
            }
            confirmLabel="Change level"
            cancelLabel="Keep current level"
            onConfirm={() => {
              if (!pendingQuickRate) return;
              const { skill, level } = pendingQuickRate;
              setPendingQuickRate(null);
              void executeQuickRate(skill, level);
            }}
          />
        </>
      )}

      <SkillDetailDialog
        skill={detailSkill}
        canEdit={workspace.canEdit}
        canReview={workspace.canReview}
        reviewPending={detailSkill !== null && reviewingSkillId === detailSkill.id}
        onOpenChange={(open) => !open && setDetailSkillId(null)}
        onOpenAssess={setAssessSkill}
        onApprove={handleApproveSkill}
        onReturn={handleOpenReturnForSkill}
      />

      <SkillReviewDialog
        target={returnTarget}
        pending={
          returnTarget !== null && reviewingKey === `${returnTarget.memberId}:${returnTarget.skillId}`
        }
        onOpenChange={(open) => !open && setReturnTarget(null)}
        onConfirmReturn={(note) => {
          if (!returnTarget) return false;
          return submitReview({
            memberId: returnTarget.memberId,
            skillId: returnTarget.skillId,
            skillName: returnTarget.skillName,
            decision: "return",
            note,
          });
        }}
      />
    </div>
  );
}
