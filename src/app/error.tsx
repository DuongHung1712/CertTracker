"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Logo } from "@/components/app-shell/logo";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function RootError({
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
    <main className="flex min-h-screen items-center justify-center bg-background p-4 sm:p-6">
      <Card className="w-full max-w-md border-border bg-card text-center">
        <CardHeader className="flex flex-col items-center space-y-2 pb-4">
          <div className="mb-1 flex size-10 items-center justify-center rounded-lg bg-accent text-accent-foreground">
            <Logo size={24} />
          </div>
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
    </main>
  );
}
