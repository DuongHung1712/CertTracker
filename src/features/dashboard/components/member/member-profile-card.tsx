import Link from "next/link";
import { Timer } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { formatYoe } from "@/features/career/format";
import { getInitials } from "@/lib/initials";
import { cn } from "@/lib/utils";

export function MemberProfileCard({
  fullName,
  teamName,
  careerRoleName,
  yoeYears,
}: {
  fullName: string;
  teamName: string | null;
  careerRoleName: string | null;
  yoeYears: number | null;
}) {
  const initials = getInitials(fullName);
  const isIncomplete = !careerRoleName || yoeYears === null;
  const roleAndTeam = [careerRoleName, teamName].filter(Boolean).join(" · ");

  return (
    <section
      aria-label="Member profile"
      className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex min-w-0 items-center gap-3">
        <div
          aria-hidden="true"
          className="flex size-11 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground font-mono font-bold text-body"
        >
          {initials}
        </div>
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="truncate text-section-title font-semibold text-foreground" title={fullName}>
            {fullName}
          </h2>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-caption text-muted-foreground">
            {roleAndTeam && <span className="truncate">{roleAndTeam}</span>}
            {roleAndTeam && yoeYears !== null && <span aria-hidden="true">·</span>}
            {yoeYears !== null && (
              <span className="inline-flex items-center gap-1">
                <Timer className="size-3 shrink-0" aria-hidden="true" />
                <span>{formatYoe(yoeYears)} of experience</span>
              </span>
            )}
          </div>
          {isIncomplete && (
            <p className="text-caption text-muted-foreground">
              Add your role and experience to get tailored recommendations.
            </p>
          )}
        </div>
      </div>

      {isIncomplete && (
        <Link
          href="/profile"
          className={cn(buttonVariants({ variant: "outline", size: "sm" }), "w-fit shrink-0")}
        >
          Complete profile →
        </Link>
      )}
    </section>
  );
}
