import Link from "next/link";
import { Logo } from "@/components/app-shell/logo";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function RootNotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4 sm:p-6">
      <Card className="w-full max-w-md border-border bg-card text-center">
        <CardHeader className="flex flex-col items-center space-y-2 pb-4">
          <div className="mb-1 flex size-10 items-center justify-center rounded-lg bg-accent text-accent-foreground">
            <Logo size={24} />
          </div>
          <CardTitle className="text-page-title font-semibold tracking-tight">
            <h1>Page not found</h1>
          </CardTitle>
          <CardDescription className="text-body text-muted-foreground text-balance">
            The page you are looking for does not exist or has been moved.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex justify-center">
          <Link href="/dashboard" className={buttonVariants()}>
            Go to dashboard
          </Link>
        </CardContent>
      </Card>
    </main>
  );
}
