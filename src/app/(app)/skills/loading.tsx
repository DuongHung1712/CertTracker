import { PageHeaderSkeleton } from "@/components/app-shell/loading-skeleton";
import { Skeleton } from "@/components/ui/skeleton";

export default function SkillsLoading() {
  return (
    <div className="flex min-w-0 flex-col gap-6" role="status" aria-busy="true" aria-label="Loading my skills">
      <PageHeaderSkeleton titleWidth="w-36" />
      <Skeleton className="h-24 w-full rounded-lg" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Skeleton className="h-24 rounded-lg" />
        <Skeleton className="h-24 rounded-lg" />
        <Skeleton className="h-24 rounded-lg" />
        <Skeleton className="h-24 rounded-lg" />
      </div>
      <Skeleton className="h-9 w-full rounded-md" />
      <Skeleton className="h-8 w-full rounded-md" />
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <div className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] items-center gap-4 border-b border-border bg-muted/50 px-4 py-2.5">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-4 w-32" />
          <Skeleton className="hidden h-4 w-16 sm:block" />
          <Skeleton className="h-4 w-14" />
        </div>
        <div className="divide-y divide-border">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto] items-center gap-4 px-4 py-3">
              <div className="flex flex-col gap-1.5">
                <Skeleton className="h-4 w-44 max-w-full" />
                <Skeleton className="h-3 w-28" />
              </div>
              <Skeleton className="h-8 w-44 rounded-md" />
              <Skeleton className="hidden h-5 w-20 rounded-full sm:block" />
              <Skeleton className="h-8 w-14 rounded-md" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
