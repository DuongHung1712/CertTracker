"use client";

import * as React from "react";
import { ArrowRight, ChevronLeft, ChevronRight, RotateCcw, Search } from "lucide-react";
import { toast } from "sonner";
import { categoryLabel, matchesSkillQuery, normalizeSkillQuery, rateSkill } from "../metrics";
import { SKILL_CATEGORIES } from "../schema";
import type { Skill, SkillCategory, SkillLevel, VerificationStatus } from "../types";
import { SkillLegendPopover } from "./skill-legend-popover";
import { SkillQuickRate } from "./skill-quick-rate";
import { useScrollableTabs } from "@/hooks/use-scrollable-tabs";
import { SkillStatus } from "./skill-status";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DiscardChangesDialog } from "@/components/discard-changes-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TooltipProvider } from "@/components/ui/tooltip";
import { pluralize } from "@/lib/plural";
import { cn } from "@/lib/utils";

type BatchFilterMode = "all" | "unrated" | "changed";

interface SkillBatchAssessDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The whole catalogue with the member's ratings already merged in. */
  skills: Skill[];
  /** Receives only skills whose level changed from their initial values. Return false to keep dialog open on error. */
  onSave: (changedSkills: Skill[]) => Promise<boolean> | boolean | void;
}

const SkillBatchRow = React.memo(function SkillBatchRow({
  skill,
  isChanged,
  showDomain,
  revertsToSelfRated,
  onRate,
}: {
  skill: Skill;
  isChanged: boolean;
  showDomain: boolean;
  revertsToSelfRated: boolean;
  onRate: (skillId: string, level: SkillLevel) => void;
}) {
  const [expanded, setExpanded] = React.useState(false);
  const rated = Boolean(skill.isSaved || isChanged);

  return (
    <TableRow
      className={cn(
        "grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-2 px-4 py-3 sm:table-row sm:px-0 sm:py-0",
        isChanged && "border-l-2 border-l-primary bg-accent/50 sm:border-l-0",
      )}
    >
      <TableCell
        className={cn(
          "col-start-1 row-start-1 block min-w-0 p-0 whitespace-normal sm:table-cell sm:w-full sm:max-w-0 sm:px-2 sm:py-2",
          isChanged && "sm:border-l-2 sm:border-l-primary",
        )}
      >
        {skill.description ? (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className="block w-full rounded-xs text-left focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span className="font-medium text-foreground">{skill.name}</span>
              {showDomain && (
                <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                  {categoryLabel(skill.category)}
                </span>
              )}
            </span>
            <span
              title={skill.description}
              className={cn(
                "mt-0.5 block text-caption text-muted-foreground",
                !expanded && "line-clamp-2",
              )}
            >
              {skill.description}
            </span>
          </button>
        ) : (
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span className="font-medium text-foreground">{skill.name}</span>
            {showDomain && (
              <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                {categoryLabel(skill.category)}
              </span>
            )}
          </span>
        )}
      </TableCell>
      <TableCell className="col-span-2 row-start-2 block p-0 sm:table-cell sm:px-2 sm:py-2">
        <SkillQuickRate
          skillName={skill.name}
          currentLevel={skill.currentLevel}
          onRate={(level) => onRate(skill.id, level)}
        />
      </TableCell>
      <TableCell className="col-start-2 row-start-1 block p-0 text-right whitespace-nowrap sm:table-cell sm:px-2 sm:py-2">
        <div className="inline-flex flex-col items-end gap-0.5">
          <div className="inline-flex items-center gap-1.5">
            {isChanged && (
              <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[11px] font-medium text-primary">
                Edited
              </span>
            )}
            {!rated ? (
              <span className="text-caption text-muted-foreground">Not rated</span>
            ) : (
              <SkillStatus status={skill.verification} />
            )}
          </div>
          {revertsToSelfRated && (
            <span className="text-[11px] text-muted-foreground">Reverts to self-rated</span>
          )}
        </div>
      </TableCell>
    </TableRow>
  );
});

/** Rate any skills in one sitting: one row per skill, changes stay local until "Save ratings". */
export function SkillBatchAssessDialog({ open, onOpenChange, skills, onSave }: SkillBatchAssessDialogProps) {
  const [draft, setDraft] = React.useState(skills);
  const [category, setCategory] = React.useState<SkillCategory>("backend");
  const [query, setQuery] = React.useState("");
  const [filterMode, setFilterMode] = React.useState<BatchFilterMode>("all");
  const [changedIds, setChangedIds] = React.useState<Set<string>>(() => new Set());
  const [confirmDiscard, setConfirmDiscard] = React.useState(false);
  const [confirmReset, setConfirmReset] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const scrollContainerRef = React.useRef<HTMLDivElement>(null);

  const initialStateById = React.useMemo(
    () =>
      new Map<string, { level: SkillLevel; isSaved: boolean; verification: VerificationStatus }>(
        skills.map((skill) => [
          skill.id,
          { level: skill.currentLevel, isSaved: Boolean(skill.isSaved), verification: skill.verification },
        ]),
      ),
    [skills],
  );

  const initialSkillById = React.useMemo(
    () => new Map<string, Skill>(skills.map((skill) => [skill.id, skill])),
    [skills],
  );

  // Start every opening from the latest ratings.
  const [prevOpen, setPrevOpen] = React.useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setDraft(skills);
      setChangedIds(new Set());
      setConfirmDiscard(false);
      setConfirmReset(false);
      setPending(false);
      setQuery("");
      setFilterMode("all");
    }
  }

  const dirty = changedIds.size > 0;

  function handleOpenChange(next: boolean) {
    if (!next && pending) return;
    if (!next && dirty) {
      setConfirmDiscard(true);
      return;
    }
    onOpenChange(next);
  }

  const normalizedQuery = normalizeSkillQuery(query);
  const showDomainTabs = !normalizedQuery && filterMode !== "changed";
  const showDomainOnRows = Boolean(normalizedQuery) || filterMode === "changed";

  const {
    tabsListRef,
    canScrollLeft: canScrollTabsLeft,
    canScrollRight: canScrollTabsRight,
    updateScrollState: updateTabsScrollState,
    scrollTabs: scrollDomainTabs,
    registerTab,
  } = useScrollableTabs({
    activeValue: category,
    enabled: open && showDomainTabs,
  });

  const rows = React.useMemo(() => {
    let base: Skill[];
    if (filterMode === "changed") {
      base = draft.filter((s) => changedIds.has(s.id));
      if (normalizedQuery) {
        base = base.filter((s) => matchesSkillQuery(s, normalizedQuery));
      }
      return base;
    }

    base = normalizedQuery
      ? draft.filter((s) => matchesSkillQuery(s, normalizedQuery))
      : draft.filter((s) => s.category === category);

    if (filterMode === "unrated") {
      // Unrated when the dialog opened: a skill rated in this sitting stays in view instead of vanishing.
      return base.filter((s) => (initialStateById.get(s.id)?.level ?? 0) === 0);
    }
    return base;
  }, [draft, filterMode, changedIds, normalizedQuery, category, initialStateById]);

  // Reset scroll position when switching tabs, filters, searching, or reopening so the top rows are never missed.
  React.useEffect(() => {
    if (!open) return;
    const el = scrollContainerRef.current;
    if (el) el.scrollTop = 0;
  }, [open, category, normalizedQuery, filterMode]);

  const ratedCount = React.useMemo(
    () => draft.filter((s) => s.currentLevel > 0).length,
    [draft],
  );

  const countFor = (id: SkillCategory) => {
    const inCategory = draft.filter((s) => s.category === id);
    return `${inCategory.filter((s) => s.currentLevel > 0).length}/${inCategory.length}`;
  };

  const level5ChangedCount = React.useMemo(
    () => draft.filter((s) => changedIds.has(s.id) && s.currentLevel === 5).length,
    [draft, changedIds],
  );

  const nextCategory = React.useMemo(() => {
    if (!showDomainTabs) return null;
    const idx = SKILL_CATEGORIES.findIndex((c) => c.id === category);
    if (idx < 0 || idx >= SKILL_CATEGORIES.length - 1) return null;
    return SKILL_CATEGORIES[idx + 1];
  }, [showDomainTabs, category]);

  const rateOne = React.useCallback(
    (skillId: string, level: SkillLevel) => {
      if (pending) return;
      const initial = initialStateById.get(skillId);
      const initialSkill = initialSkillById.get(skillId);
      const revertsToInitial = Boolean(initial && level === initial.level && initialSkill);

      setDraft((prev) =>
        prev.map((s) => {
          if (s.id !== skillId) return s;
          if (revertsToInitial && initialSkill) return initialSkill;
          return { ...rateSkill(s, level), isSaved: true };
        }),
      );
      setChangedIds((prev) => {
        const next = new Set(prev);
        if (revertsToInitial) next.delete(skillId);
        else next.add(skillId);
        return next;
      });
    },
    [initialStateById, initialSkillById, pending],
  );

  function confirmResetRatings() {
    if (pending) return;
    setDraft(skills);
    setChangedIds(new Set());
    setConfirmReset(false);
    toast.success("Ratings reset");
  }

  async function save() {
    if (!dirty || pending) return;
    const changedSkills = draft.filter((s) => changedIds.has(s.id));
    if (changedSkills.length === 0) return;

    setPending(true);
    try {
      const result = await onSave(changedSkills);
      if (result !== false) {
        setChangedIds(new Set());
        onOpenChange(false);
      }
    } finally {
      setPending(false);
    }
  }

  const emptyMessage = normalizedQuery
    ? `No skills match “${query.trim()}”.`
    : filterMode === "changed"
      ? "No unsaved changes yet."
      : `All skills in ${categoryLabel(category)} are rated.`;

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent size="xl" scrollable={false} className="h-[85dvh]">
          <DialogHeader className="shrink-0 flex-row items-start justify-between gap-4 border-b border-border py-4 pr-8 pl-5">
            <div className="min-w-0">
              <DialogTitle className="text-section-title">Rate skills</DialogTitle>
              <DialogDescription>Rate any skills you want to update. Nothing changes until you save.</DialogDescription>
            </div>
            <p className="shrink-0 pr-8 text-caption text-muted-foreground tabular-nums">
              {ratedCount} of {draft.length} rated
            </p>
          </DialogHeader>

          <div className="flex shrink-0 flex-col gap-2.5 border-b border-border px-5 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-1 flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-64">
                  <Search aria-hidden className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    aria-label="Search all skills"
                    placeholder="Search all skills, e.g. Kafka"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    className="h-8 pl-8"
                  />
                </div>
                <div role="group" aria-label="Filter skills" className="inline-flex items-center gap-1">
                  {(
                    [
                      { id: "all", label: "All" },
                      { id: "unrated", label: "Unrated" },
                      { id: "changed", label: `Changed (${changedIds.size})` },
                    ] as const
                  ).map((chip) => {
                    const active = filterMode === chip.id;
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setFilterMode(chip.id)}
                        className={cn(
                          "inline-flex h-8 items-center rounded-md border px-2.5 text-caption font-medium tabular-nums transition-colors",
                          "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                          active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border bg-card text-muted-foreground hover:border-foreground/40 hover:text-foreground",
                        )}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              {dirty && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={pending}
                  onClick={() => setConfirmReset(true)}
                >
                  <RotateCcw aria-hidden className="size-3.5" />
                  Reset
                </Button>
              )}
            </div>

            {showDomainTabs && (
              <div className="relative flex items-center">
                {canScrollTabsLeft && (
                  <button
                    type="button"
                    aria-label="Scroll categories left"
                    onClick={() => scrollDomainTabs("left")}
                    className="absolute left-0 z-10 flex h-full cursor-pointer items-center bg-gradient-to-r from-card via-card/95 to-transparent pr-3 pl-0.5 text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <ChevronLeft aria-hidden className="size-4" />
                  </button>
                )}
                <Tabs
                  value={category}
                  onValueChange={(value) => setCategory(value as SkillCategory)}
                  className="w-full min-w-0"
                >
                  <TabsList
                    ref={tabsListRef}
                    variant="line"
                    onScroll={updateTabsScrollState}
                    className="flex h-auto w-full flex-nowrap items-center justify-start gap-1 overflow-x-auto p-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden group-data-horizontal/tabs:h-auto"
                  >
                    {SKILL_CATEGORIES.map((c) => (
                      <TabsTrigger
                        key={c.id}
                        ref={registerTab(c.id)}
                        value={c.id}
                        className="h-auto shrink-0 flex-none py-1.5 whitespace-nowrap group-data-horizontal/tabs:after:bottom-0"
                      >
                        {c.label}{" "}
                        <span className="text-xs text-muted-foreground tabular-nums">{countFor(c.id)}</span>
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </Tabs>
                {canScrollTabsRight && (
                  <button
                    type="button"
                    aria-label="Scroll categories right"
                    onClick={() => scrollDomainTabs("right")}
                    className="absolute right-0 z-10 flex h-full cursor-pointer items-center bg-gradient-to-l from-card via-card/95 to-transparent pl-3 pr-0.5 text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <ChevronRight aria-hidden className="size-4" />
                  </button>
                )}
              </div>
            )}
          </div>

          <TooltipProvider delay={300}>
            <div
              ref={scrollContainerRef}
              className="relative flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden overscroll-contain scroll-pt-11 sm:overflow-auto"
            >
              <Table
                containerClassName="overflow-visible"
                className="block w-full border-separate border-spacing-0 text-table sm:table"
              >
                <TableHeader className="hidden sm:table-header-group [&_tr]:border-b-0">
                  <TableRow className="border-b-0 hover:bg-transparent">
                    <TableHead className="sticky top-0 z-10 border-b border-border bg-muted shadow-[0_-4px_0_var(--muted)]">
                      Skill
                    </TableHead>
                    <TableHead className="sticky top-0 z-10 border-b border-border bg-muted shadow-[0_-4px_0_var(--muted)]">
                      <span className="inline-flex items-center gap-1">
                        Your level
                        <SkillLegendPopover align="start" />
                      </span>
                    </TableHead>
                    <TableHead className="sticky top-0 z-10 border-b border-border bg-muted text-right shadow-[0_-4px_0_var(--muted)]">
                      Status
                    </TableHead>
                  </TableRow>
                </TableHeader>
                {rows.length > 0 && (
                  <TableBody className="block divide-y divide-border sm:table-row-group sm:divide-y-0 [&_td]:sm:border-b [&_td]:sm:border-border [&_tr:last-child_td]:sm:border-b-0">
                    {rows.map((skill) => {
                      const isChanged = changedIds.has(skill.id);
                      const initial = initialStateById.get(skill.id);
                      const revertsToSelfRated =
                        isChanged &&
                        (initial?.verification === "certified" || initial?.verification === "pending_review") &&
                        skill.verification === "self_assessed";
                      return (
                        <SkillBatchRow
                          key={skill.id}
                          skill={skill}
                          isChanged={isChanged}
                          showDomain={showDomainOnRows}
                          revertsToSelfRated={revertsToSelfRated}
                          onRate={rateOne}
                        />
                      );
                    })}
                  </TableBody>
                )}
              </Table>
              {rows.length === 0 && (
                <div className="flex flex-1 items-center justify-center p-8 text-center text-body text-muted-foreground">
                  {emptyMessage}
                </div>
              )}
              {nextCategory && (
                <div className="flex justify-end border-t border-border px-4 py-3">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setCategory(nextCategory.id)}
                  >
                    Next: {nextCategory.label}
                    <ArrowRight aria-hidden className="size-3.5" />
                  </Button>
                </div>
              )}
            </div>
          </TooltipProvider>

          <div className="flex shrink-0 flex-col gap-2 border-t border-border px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col gap-0.5 text-caption text-muted-foreground" aria-live="polite">
              <p>
                {dirty
                  ? `${pluralize(changedIds.size, "skill")} changed. Save to update your profile.`
                  : "Tip: click a number, or use Left/Right arrows."}
              </p>
              {level5ChangedCount > 0 && (
                <p className="text-foreground">
                  {pluralize(level5ChangedCount, "Level 5 rating")} will be sent for manager review.
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={pending} onClick={() => handleOpenChange(false)}>
                Cancel
              </Button>
              <Button type="button" disabled={!dirty || pending} onClick={save}>
                {pending
                  ? "Saving…"
                  : dirty
                    ? `Save ${pluralize(changedIds.size, "rating")}`
                    : "Save ratings"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title="Reset unsaved ratings?"
        description={`This will discard ${pluralize(changedIds.size, "unsaved rating")} and restore your previous levels.`}
        confirmLabel="Reset"
        cancelLabel="Keep editing"
        onConfirm={confirmResetRatings}
      />

      <DiscardChangesDialog
        open={confirmDiscard}
        onOpenChange={setConfirmDiscard}
        onDiscard={() => {
          setConfirmDiscard(false);
          setChangedIds(new Set());
          onOpenChange(false);
        }}
      />
    </>
  );
}
