import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

/** One KPI. Render inside a `<dl>`; `hint` is a second line of context (e.g. "3 of them expiring soon"). */
export function KpiTile({
  label,
  value,
  hint,
  verified,
  onClick,
  active = false,
  pressed,
}: {
  label: string;
  value: number | string;
  hint?: string;
  verified?: boolean;
  onClick?: () => void;
  active?: boolean;
  pressed?: boolean;
}) {
  const formattedValue = typeof value === "number" ? formatNumber(value) : value;
  const isPressed = pressed ?? active;
  const accessibleLabel = hint ? `${label}: ${formattedValue}, ${hint}` : `${label}: ${formattedValue}`;

  if (onClick) {
    return (
      <div
        data-slot="kpi-tile"
        data-verified={verified ? "true" : undefined}
        data-active={active ? "true" : undefined}
        className={cn(
          "relative flex min-w-0 flex-col gap-1 rounded-lg border border-border bg-card p-4 transition-colors",
          "hover:border-foreground/30",
          "has-[:focus-visible]:outline-none has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50",
          active && "border-primary bg-primary/5 ring-1 ring-primary",
        )}
      >
        <dt className="text-label uppercase text-muted-foreground">{label}</dt>
        <dd className="text-kpi tabular-nums text-foreground tracking-tight">
          <button
            type="button"
            aria-pressed={isPressed}
            aria-label={accessibleLabel}
            onClick={onClick}
            className="min-h-6 min-w-6 text-left focus-visible:outline-none after:absolute after:inset-0 after:rounded-lg"
          >
            {formattedValue}
          </button>
        </dd>
        {hint && <dd className="text-caption text-muted-foreground">{hint}</dd>}
      </div>
    );
  }

  return (
    <div
      data-slot="kpi-tile"
      data-verified={verified ? "true" : undefined}
      className="flex min-w-0 flex-col gap-1 rounded-lg border border-border bg-card p-4 transition-colors"
    >
      <dt className="text-label uppercase text-muted-foreground">{label}</dt>
      <dd className="text-kpi tabular-nums text-foreground tracking-tight">{formattedValue}</dd>
      {hint && <dd className="text-caption text-muted-foreground">{hint}</dd>}
    </div>
  );
}
