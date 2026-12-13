import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export default function AppNotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center justify-center py-16 text-center">
      <Card className="w-full border-border bg-card text-center">
        <CardHeader className="flex flex-col items-center space-y-2 pb-4">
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
    </div>
  );
}
