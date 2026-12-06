"use client";

import Link from "next/link";
import { EmptyState } from "@/components/data/empty-state";
import { Button, buttonVariants } from "@/components/ui/button";

export default function AppError({
  error,
  reset,
  retry,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  retry?: () => void;
}) {
  const handleRetry = retry ?? reset;

  return (
    <div className="flex min-h-[50vh] flex-1 items-center justify-center">
      <div className="w-full max-w-md rounded-xl border border-border bg-card shadow-xs">
        <EmptyState
          title="Something went wrong"
          description={
            error.digest
              ? `An unexpected error occurred while loading this page. Reference: ${error.digest}`
              : "An unexpected error occurred while loading this page. Try again or return to the dashboard."
          }
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button type="button" onClick={() => handleRetry()}>
                Try again
              </Button>
              <Link href="/dashboard" className={buttonVariants({ variant: "outline" })}>
                Back to Dashboard
              </Link>
            </div>
          }
        />
      </div>
    </div>
  );
}
