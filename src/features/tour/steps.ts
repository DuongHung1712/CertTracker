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
 * Builds the ordered dashboard tour steps for a user based on their role and
 * whether their account is linked to a member profile.
 */
export function dashboardTourSteps(role: Role, hasMember: boolean): TourStep[] {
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

/**
 * Builds the ordered My learning tour steps on `/me`. The AI step is included
 * only when the AI certificate reader is enabled so the tour never describes
 * a button the user cannot see.
 */
export function myLearningTourSteps(aiReaderEnabled: boolean): TourStep[] {
  const steps: TourStep[] = [
    {
      selector: '[data-tour="tab-certificates"]',
      title: "Your certificates",
      description: "Exams passed and course certificates, with their approval status.",
    },
    {
      selector: '[data-tour="add-certificate"]',
      title: "Add a certificate by hand",
      description:
        "On the Certificates tab, press Add certificate, pick it from the catalogue, fill the dates and attach the file or a link as evidence. Save, and your manager approves it.",
    },
  ];

  if (aiReaderEnabled) {
    steps.push({
      selector: '[data-tour="add-certificate"]',
      title: "Or let AI fill it",
      description:
        "In the Add form, drop the certificate PDF or image at the top; AI fills the form. Check every field before you Save.",
    });
  }

  steps.push(
    {
      selector: '[data-tour="tab-learning"]',
      title: "Your courses and exams",
      description:
        "What you are studying for now. When you finish one, add its certificate from that row's menu.",
    },
    {
      selector: '[data-tour="my-learning-tour"]',
      title: "Need this again?",
      description: "This button replays the tour.",
    },
  );

  return steps;
}

/** What the picker offers when a certificate is not in the catalogue (mirrors RecordSheet's hint). */
export type MissingCertificateAction = "catalogue" | "propose" | "ask";

const MISSING_CERTIFICATE_TEXT: Record<MissingCertificateAction, string> = {
  catalogue: "Not there? Add it in the Catalogue first.",
  propose: "Not there? Propose a new one; an admin approves it and you can save meanwhile.",
  ask: "Not there? Ask an admin to add it to the Catalogue.",
};

/**
 * Steps inside the Add certificate form. With the AI reader on, its card is the
 * evidence upload, so the plain Evidence step is left out.
 */
export function addCertificateTourSteps(
  aiReaderEnabled: boolean,
  missing: MissingCertificateAction,
): TourStep[] {
  const steps: TourStep[] = [];

  if (aiReaderEnabled) {
    steps.push({
      selector: '[data-tour="record-ai"]',
      title: "Let AI fill it",
      description:
        "Drop the certificate PDF or image here. AI fills the form and the file is kept as evidence. Check every field before you Save.",
    });
  }

  steps.push(
    {
      selector: '[data-tour="record-kind"]',
      title: "What are you adding?",
      description: "A certificate from an exam you passed, or the certificate a course gives when you finish it.",
    },
    {
      selector: '[data-tour="record-certificate"]',
      title: "Pick it from the catalogue",
      description: `Type to search. ${MISSING_CERTIFICATE_TEXT[missing]}`,
    },
    {
      selector: '[data-tour="record-issued"]',
      title: "When you got it",
      description: "The day you passed the exam, or the day a course certificate was issued. An exam's expiry is worked out from it.",
    },
    {
      selector: '[data-tour="record-url"]',
      title: "Link (optional)",
      description: "The public certificate or verification page, if there is one.",
    },
  );

  if (!aiReaderEnabled) {
    steps.push({
      selector: '[data-tour="record-evidence"]',
      title: "Evidence",
      description: "Attach the certificate file (PDF or image) so your manager can check it.",
    });
  }

  steps.push({
    selector: '[data-tour="record-save"]',
    title: "Save",
    description: "A member's certificate then waits for a manager to approve it. The (?) at the top replays this guide.",
  });

  return steps;
}
