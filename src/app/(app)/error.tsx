"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function AppError({
  error,
  reset,
  retry,
}: {
  error: Error & { digest?: string };
  reset?: () => void;
  retry?: () => void;
}) {
  useEffect(() => {
    console.error("[error-boundary]", error.name, error.digest ?? "no-digest");
  }, [error]);

  const handleRetry = () => {
    (reset ?? retry)?.();
  };

  return (
    <div className="flex min-h-[50vh] flex-1 items-center justify-center">
      <Card className="w-full max-w-md border-border bg-card text-center shadow-xs">
        <CardHeader className="flex flex-col items-center space-y-2 pb-4">
          <CardTitle className="text-page-title font-semibold tracking-tight">
            <h1>Something went wrong</h1>
          </CardTitle>
          <CardDescription className="text-body text-muted-foreground text-balance">
            {error.digest
              ? `An unexpected error occurred while loading this page. Reference: ${error.digest}`
              : "An unexpected error occurred while loading this page. Try again or return to the dashboard."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-center gap-2">
          <Button type="button" onClick={handleRetry}>
            Try again
          </Button>
          <Link href="/dashboard" className={buttonVariants({ variant: "outline" })}>
            Back to Dashboard
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
