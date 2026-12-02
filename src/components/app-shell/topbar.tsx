"use client";

import { Suspense } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage } from "@/components/ui/breadcrumb";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { labelForPath } from "@/components/app-shell/nav";
import { NotificationsMenu } from "@/components/app-shell/notifications-menu";
import { UserMenu } from "@/components/app-shell/user-menu";
import type { Role } from "@/components/status/labels";

function TopbarBreadcrumbLabel({
  pathname,
  role,
  hasMember,
}: {
  pathname: string;
  role: Role;
  hasMember: boolean;
}) {
  const searchParams = useSearchParams();
  const viewingOtherMember = Boolean(searchParams?.get("memberId")?.trim());
  return (
    <BreadcrumbPage>
      {labelForPath(pathname, { role, hasMember, viewingOtherMember })}
    </BreadcrumbPage>
  );
}

export function Topbar({
  email,
  role,
  hasMember = true,
}: {
  email: string;
  role: Role;
  hasMember?: boolean;
}) {
  const pathname = usePathname();
  const fallbackLabel = labelForPath(pathname, { role, hasMember });
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b bg-card px-4">
      <Tooltip>
        <TooltipTrigger
          render={<SidebarTrigger aria-label="Show or hide the menu" className="size-9 sm:size-8" />}
        />
        <TooltipContent side="bottom" align="start">
          <span>Show or hide the menu</span>
        </TooltipContent>
      </Tooltip>
      <Separator orientation="vertical" className="h-5" />
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <Suspense fallback={<BreadcrumbPage>{fallbackLabel}</BreadcrumbPage>}>
              <TopbarBreadcrumbLabel pathname={pathname} role={role} hasMember={hasMember} />
            </Suspense>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <div className="ml-auto flex items-center gap-1.5">
        <NotificationsMenu />
        <UserMenu email={email} role={role} />
      </div>
    </header>
  );
}
