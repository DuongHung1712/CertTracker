import { navForUser, type NavItem } from "@/components/app-shell/nav";
import type { Role } from "@/components/status/labels";

export type TourStep = {
  selector: string;
  title: string;
  description: string;
};

const TOUR_NAV_ORDER = [
  "/me",
  "/skills",
  "/goals",
  "/courses",
  "/members",
  "/records",
] as const;

type TourNavHref = (typeof TOUR_NAV_ORDER)[number];

function descriptionForNav(href: TourNavHref, role: Role, hasMember: boolean): string {
  const isLeader = role === "admin" || role === "manager";

  switch (href) {
    case "/me":
      return "Submit certificates and track your courses.";
    case "/skills":
      if (!hasMember) {
        return "Review Level 5 requests and switch between members.";
      }
      return isLeader
        ? "Rate your skills 1–5, attach a link or file as evidence, and send Level 5 for review. Managers also review Level 5 requests here."
        : "Rate your skills 1–5, attach a link or file as evidence, and send Level 5 for review.";
    case "/goals":
      return "Your goals for this quarter.";
    case "/courses":
      return "Every certificate and course you can work towards.";
    case "/members":
      return "Browse team members, profiles, and skill levels.";
    case "/records":
      return "Review submitted certificates and track team learning.";
  }
}

/**
 * Builds the ordered product tour steps for a user based on their role and
 * whether their account is linked to a member profile.
 */
export function tourSteps(role: Role, hasMember: boolean): TourStep[] {
  const isLeader = role === "admin" || role === "manager";
  const navByHref = new Map<string, NavItem>(
    navForUser(role, hasMember).map((item) => [item.href, item]),
  );

  const steps: TourStep[] = [
    {
      selector: "#main-content",
      title: "Welcome to CertTracker",
      description: isLeader
        ? "Your dashboard: your team's certificates, expiries and progress."
        : "Your dashboard: certificates expiring soon and your learning progress.",
    },
  ];

  for (const href of TOUR_NAV_ORDER) {
    const item = navByHref.get(href);
    if (!item) continue;
    steps.push({
      selector: `[data-tour="nav-${item.href}"]`,
      title: item.label,
      description: descriptionForNav(href, role, hasMember),
    });
  }

  steps.push({
    selector: '[data-tour="user-menu"]',
    title: "Your menu",
    description:
      "Change the visual style (Classic, Vault, Nordic), dark mode, or take this tour again.",
  });

  return steps;
}
