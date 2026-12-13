import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/app-shell/page-header";
import { EmptyState } from "@/components/data/empty-state";
import { getCurrentUser } from "@/features/auth/queries";
import { AdminDashboardView } from "@/features/dashboard/components/admin/admin-dashboard-view";
import { ManagerDashboardView } from "@/features/dashboard/components/manager/manager-dashboard-view";
import { MemberDashboardView } from "@/features/dashboard/components/member/member-dashboard-view";
import {
  loadAdminDashboard,
  loadManagerDashboard,
  loadMemberDashboard,
} from "@/features/dashboard/load";
import { ProductTour } from "@/features/tour/components/product-tour";
import { dashboardTourSteps } from "@/features/tour/steps";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ tour?: string | string[] }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  // The menu's "Take a quick tour" opens /dashboard?tour=1: start the tour again even after completion.
  const { tour } = await searchParams;
  const forceTour = (Array.isArray(tour) ? tour[0] : tour) === "1";
  const tourNode = (
    <ProductTour
      tour="dashboard"
      steps={dashboardTourSteps(user.role, user.memberId != null)}
      autoStart={!user.toursSeen.includes("dashboard") || forceTour}
    />
  );

  if (user.role === "member") {
    if (!user.memberId) {
      return (
        <>
          {tourNode}
          <div className="flex min-w-0 flex-col gap-6">
            <PageHeader title="Dashboard" description="Personal certificates and progress." />
            <EmptyState
              title="Your account is not linked to a member"
              description="Ask your admin to link your account to a member so your certificates show here."
            />
          </div>
        </>
      );
    }
    return (
      <>
        {tourNode}
        <MemberDashboardView {...(await loadMemberDashboard(user, user.memberId))} />
      </>
    );
  }

  if (user.role === "manager") {
    return (
      <>
        {tourNode}
        <ManagerDashboardView {...(await loadManagerDashboard(user))} />
      </>
    );
  }

  return (
    <>
      {tourNode}
      <AdminDashboardView {...(await loadAdminDashboard(user))} />
    </>
  );
}
