export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-page-title text-balance wrap-anywhere">{title}</h1>
        {description && <p className="text-body text-muted-foreground">{description}</p>}
      </div>
      {/* shrink-0: next to the title the description wraps, not the buttons. */}
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
