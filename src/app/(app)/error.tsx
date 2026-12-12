"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[error-boundary]", error.name, error.digest ?? "no-digest");
  }, [error]);

  return (
    <div className="mx-auto flex max-w-md flex-col items-center justify-center py-16 text-center">
      <Card className="w-full border-border bg-card text-center">
        <CardHeader className="flex flex-col items-center space-y-2 pb-4">
          <CardTitle className="text-page-title font-semibold tracking-tight">
            <h1>Something went wrong</h1>
          </CardTitle>
          <CardDescription className="text-body text-muted-foreground text-balance">
            An unexpected error happened while loading this page. Try again, or return to the dashboard.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-center gap-2">
          <Button type="button" onClick={reset}>
            Try again
          </Button>
          <Link href="/dashboard" className={buttonVariants({ variant: "outline" })}>
            Go to dashboard
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
