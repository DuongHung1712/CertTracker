import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/app-shell/page-header";
import { EmptyState } from "@/components/data/empty-state";
import { getCurrentUser } from "@/features/auth/queries";
import { QuarterlyTargetCard } from "@/features/dashboard/components/member/quarterly-target-card";

export const metadata: Metadata = { title: "Quarterly goals" };

const GOALS_DESCRIPTION = "Set a certificate goal for each quarter and follow it with your team.";

export default async function GoalsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!user.memberId) {
    return (
      <div className="flex min-w-0 flex-col gap-6">
        <PageHeader title="Quarterly goals" description={GOALS_DESCRIPTION} />
        <EmptyState
          title="Your account is not linked to a member"
          description="Ask your admin to link your account to a member so your goals show here."
        />
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageHeader title="Quarterly goals" description={GOALS_DESCRIPTION} />
      <div className="max-w-2xl">
        <QuarterlyTargetCard />
      </div>
    </div>
  );
}
