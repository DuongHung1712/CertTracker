"use client";

import * as React from "react";
import { LEVEL_SCALE_GUIDE, SKILL_LEVELS } from "../schema";
import type { SkillLevel } from "../types";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export interface SkillQuickRateProps {
  skillName: string;
  currentLevel: SkillLevel | null;
  onRate: (level: SkillLevel) => void;
  className?: string;
}

const KEY_TO_LEVEL: Record<string, (current: SkillLevel | null) => SkillLevel> = {
  ArrowRight: (c) => Math.min(5, (c ?? 0) + 1) as SkillLevel,
  ArrowLeft: (c) => Math.max(0, (c ?? 0) - 1) as SkillLevel,
  Home: () => 0,
  End: () => 5,
};

/**
 * One-click 0–5 rating. A radio group with roving focus: Left/Right arrows,
 * Home/End and digit keys change the level without hijacking vertical scroll.
 */
export function SkillQuickRate({ skillName, currentLevel, onRate, className }: SkillQuickRateProps) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const focusLevel: SkillLevel = currentLevel ?? 0;

  function handleKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const next = /^[0-5]$/.test(e.key) ? (Number(e.key) as SkillLevel) : KEY_TO_LEVEL[e.key]?.(currentLevel);
    if (next === undefined) return;
    e.preventDefault();
    onRate(next);
    containerRef.current?.querySelector<HTMLButtonElement>(`[data-level="${next}"]`)?.focus();
  }

  return (
    <div
      ref={containerRef}
      role="radiogroup"
      data-tour="skills-quick-rate"
      aria-label={`Your level for ${skillName}`}
      onKeyDown={handleKeyDown}
      className={cn("inline-flex items-center gap-1.5 sm:gap-1", className)}
    >
      {SKILL_LEVELS.map((level) => {
        const info = LEVEL_SCALE_GUIDE[level];
        const isSelected = currentLevel === level;
        const label = info.requiresReview
          ? `Level ${level}, ${info.title} (requires manager review)`
          : `Level ${level}, ${info.title}`;
        return (
          <Tooltip key={level}>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  role="radio"
                  data-level={level}
                  aria-checked={isSelected}
                  aria-label={label}
                  title={`${level} · ${info.title}`}
                  tabIndex={focusLevel === level ? 0 : -1}
                  onClick={() => onRate(level)}
                  className={cn(
                    "inline-flex min-h-10 min-w-10 items-center justify-center rounded-md border font-mono text-caption tabular-nums transition-colors sm:min-h-0 sm:min-w-0 sm:size-8",
                    "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                    isSelected
                      ? level > 0
                        ? "border-primary bg-primary font-semibold text-primary-foreground"
                        : "border-foreground/30 bg-muted font-semibold text-foreground"
                      : "border-border bg-card text-muted-foreground hover:border-foreground/40 hover:text-foreground",
                  )}
                />
              }
            >
              {level}
            </TooltipTrigger>
            <TooltipContent side="top" className="max-w-64 text-left">
              <span className="font-semibold">
                {level} · {info.title}
              </span>
              <span className="block">{info.officialLegend}</span>
            </TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}
