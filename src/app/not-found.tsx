import Link from "next/link";
import { FileQuestion } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-1 items-center justify-center bg-background px-6 py-16 text-foreground">
      <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-xl border border-border bg-card p-8 text-center shadow-xs">
        <div className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <FileQuestion className="size-6" aria-hidden="true" />
        </div>
        <div className="flex flex-col gap-1.5">
          <p className="font-mono text-caption font-medium tracking-wider text-muted-foreground uppercase">404</p>
          <h1 className="text-page-title font-semibold tracking-tight text-foreground">Page not found</h1>
          <p className="text-body text-muted-foreground">
            The page you are looking for does not exist or has been moved.
          </p>
        </div>
        <Link href="/dashboard" className={buttonVariants({ size: "lg" })}>
          Back to Dashboard
        </Link>
      </div>
    </main>
  );
}
