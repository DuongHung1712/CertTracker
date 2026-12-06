import { AlertCircle, ArrowRight, Award, CalendarClock, CheckCircle2, Clock, PlayCircle } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { MemberKpis, MemberView } from "@/features/dashboard/member-metrics";
import { formatDate } from "@/lib/format";
import { daysLeftLabel, pluralize } from "@/lib/plural";
import { cn } from "@/lib/utils";

/** Keeps the four tiles the same height whatever they hold. */
const KPI_TILE_MIN_HEIGHT = "min-h-[175px]";

type Tone = "primary" | "neutral" | "warning" | "danger";

const TILE_SURFACE: Record<Tone, string> = {
  primary: "border-transparent bg-primary text-primary-foreground",
  neutral: "border-border bg-card",
  warning: "border-[var(--status-expiring-soon-border)] bg-card",
  danger: "border-destructive/30 bg-card",
};
const LABEL_COLOUR: Record<Tone, string> = {
  primary: "text-primary-foreground-muted",
  neutral: "text-muted-foreground",
  warning: "text-[var(--status-expiring-soon-fg)]",
  danger: "text-destructive",
};
const VALUE_COLOUR: Record<Tone, string> = {
  primary: "text-primary-foreground",
  neutral: "text-foreground",
  warning: "text-foreground",
  danger: "text-foreground",
};
const MUTED_COLOUR: Record<Tone, string> = {
  primary: "text-primary-foreground-muted",
  neutral: "text-muted-foreground",
  warning: "text-muted-foreground",
  danger: "text-muted-foreground",
};

/**
 * One tile. The label is the link (stretched over the whole tile) to /me narrowed to the tile's items, so the
 * number always leads somewhere.
 */
function Tile({
  label,
  view,
  href,
  tone,
  icon,
  value,
  summary,
  children,
}: {
  label: string;
  view: MemberView;
  href?: string;
  tone: Tone;
  icon: ReactNode;
  value: number | string;
  /** One line per entry. */
  summary: string | string[];
  children: ReactNode;
}) {
  return (
    <li
      data-slot="kpi-tile"
      className={cn(
        "group/tile relative flex min-w-0 flex-col justify-between rounded-lg border p-3.5 transition-colors focus-within:ring-[3px] focus-within:ring-ring/50",
        TILE_SURFACE[tone],
        tone === "primary" ? "hover:bg-primary/90" : "hover:bg-accent/40",
        KPI_TILE_MIN_HEIGHT,
      )}
    >
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex items-center justify-between gap-1">
          <p className={cn("min-w-0 truncate font-mono text-label uppercase tracking-wider", LABEL_COLOUR[tone])}>
            <Link
              href={href ?? `/me?view=${view}`}
              className="outline-none after:absolute after:inset-0 after:rounded-lg"
            >
              {label}
            </Link>
          </p>
          <span className={cn("shrink-0", LABEL_COLOUR[tone])}>{icon}</span>
        </div>
        <p data-slot="kpi-value" className={cn("mt-1 text-kpi font-semibold tabular-nums tracking-tight", VALUE_COLOUR[tone])}>
          {value}
        </p>
        {(Array.isArray(summary) ? summary : [summary]).map((line, index) => (
          <p key={`${index}-${line}`} className={cn("min-w-0 line-clamp-2 break-words text-caption leading-tight", MUTED_COLOUR[tone])} title={line}>
            {line}
          </p>
        ))}
      </div>
      <div
        className={cn(
          "flex min-w-0 flex-col gap-1.5 border-t pt-2 text-caption",
          tone === "primary" ? "border-primary-foreground/20" : "border-border",
        )}
      >
        {children}
      </div>
    </li>
  );
}

/** Last line of a tile: what to do or what is next, with an arrow that nudges on hover. */
function Footer({ children, strong }: { children: ReactNode; strong?: boolean }) {
  return (
    <span className="flex min-w-0 items-center justify-between gap-1">
      <span className={cn("min-w-0 truncate", strong && "font-medium")}>{children}</span>
      <ArrowRight
        className="size-3 shrink-0 transition-transform group-hover/tile:translate-x-0.5 motion-reduce:transition-none"
        aria-hidden="true"
      />
    </span>
  );
}

export function MemberKpiCards({ kpis, learningError }: { kpis: MemberKpis; learningError?: string }) {
  const held = kpis.validCount + kpis.completionDoneCount;
  const needsAction = kpis.needsActionCount;
  const hasExpired = kpis.expiredCount > 0;
  const hasExpiring = kpis.expiringCount > 0;
  const hasReturned = kpis.returnedCount > 0;
  const progress = kpis.activeInProgress?.progress ?? 0;

  const needsSummary =
    hasExpired || hasReturned
      ? [
          hasExpired ? pluralize(kpis.expiredCount, "expired exam") : null,
          hasReturned ? `${kpis.returnedCount} returned` : null,
          hasExpiring ? `${kpis.expiringCount} expiring` : null,
        ]
          .filter(Boolean)
          .join(" · ")
      : hasExpiring
        ? `Next: ${kpis.leastDaysRecord?.certificateName ?? "an exam certificate"}`
        : "No renewals due in 60 days";

  return (
    <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {/* "Valid": what the member holds today, approved and not expired (the /me list calls it Valid too). */}
      <Tile
        label="Valid"
        view="held"
        href={held === 0 && kpis.waitingCount > 0 ? "/me?view=waiting" : undefined}
        tone="primary"
        icon={<Award className="size-3.5" aria-hidden="true" />}
        value={held}
        // Exam and course certificates on their own lines so the two kinds read apart.
        summary={[
          ...(held > 0
            ? [pluralize(kpis.validCount, "exam certificate"), pluralize(kpis.completionDoneCount, "course certificate")]
            : kpis.waitingCount > 0
              ? []
              : ["None yet"]),
          ...(kpis.waitingCount > 0 ? [`${kpis.waitingCount} waiting for approval`] : []),
        ]}
      >
        {/* With nothing valid the list would be empty, so offer only the waiting items. */}
        {(held > 0 || kpis.waitingCount === 0) && <Footer>View all</Footer>}
        {kpis.waitingCount > 0 && (
          // `relative` lifts it above the tile's stretched label link.
          <Link
            href="/me?view=waiting"
            className="relative inline-flex min-h-6 min-w-6 w-fit items-center py-0.5 text-caption hover:underline"
          >
            See waiting items
          </Link>
        )}
      </Tile>

      <Tile
        label="Needs action"
        view="needs-action"
        tone={hasExpired ? "danger" : hasReturned || hasExpiring ? "warning" : "neutral"}
        icon={
          hasExpired || hasReturned ? (
            <AlertCircle className="size-3.5" aria-hidden="true" />
          ) : hasExpiring ? (
            <Clock className="size-3.5" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="size-3.5" aria-hidden="true" />
          )
        }
        value={needsAction}
        summary={needsSummary}
      >
        {hasExpired ? (
          <Footer strong>Renew first</Footer>
        ) : hasReturned ? (
          <Footer strong>Fix and resubmit</Footer>
        ) : hasExpiring && kpis.leastDaysRecord ? (
          <Footer strong>{daysLeftLabel(kpis.leastDaysRecord.daysToExpiry)}</Footer>
        ) : (
          <span className="flex items-center gap-1.5 font-medium text-primary">
            <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
            All up to date
          </span>
        )}
      </Tile>

      <Tile
        label="In progress"
        view="in-progress"
        // The journey lives on the Learning tab (decision #72).
        href={!learningError && kpis.inProgressCount === 0 ? "/courses" : "/me?tab=learning&status=in_progress"}
        tone="neutral"
        icon={<PlayCircle className="size-3.5 text-primary" aria-hidden="true" />}
        value={learningError ? "—" : kpis.inProgressCount}
        summary={learningError ? "Could not load" : kpis.inProgressCount > 0 ? "Update as you go" : "Nothing in progress"}
      >
        {learningError ? (
          <Footer>Open My learning</Footer>
        ) : kpis.activeInProgress ? (
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate font-medium text-foreground" title={kpis.activeInProgress.certificateName}>
                {kpis.activeInProgress.certificateName}
              </span>
              <span className="shrink-0 font-semibold tabular-nums text-foreground">{progress}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-sm bg-muted" aria-hidden="true">
              <div className="h-full rounded-sm bg-primary" style={{ width: `${progress}%` }} />
            </div>
          </div>
        ) : (
          <Footer>Explore catalogue</Footer>
        )}
      </Tile>

      <Tile
        label="Up next"
        view="up-next"
        href={!learningError && kpis.notStartedCount > 0 ? "/me?tab=learning&status=not_started" : "/me?tab=learning"}
        tone="neutral"
        icon={<CalendarClock className="size-3.5 text-primary" aria-hidden="true" />}
        value={learningError ? "—" : kpis.notStartedCount}
        summary={learningError ? "Could not load" : kpis.nextPlanned?.certificateName ?? "Nothing planned"}
      >
        <Footer strong={!learningError && Boolean(kpis.nextPlanned?.plannedExamDate)}>
          {learningError
            ? "Open My learning"
            : kpis.nextPlanned?.plannedExamDate
              ? formatDate(kpis.nextPlanned.plannedExamDate)
              : kpis.nextPlanned
                ? "Set a date"
                : "Plan one"}
        </Footer>
      </Tile>
    </ul>
  );
}
