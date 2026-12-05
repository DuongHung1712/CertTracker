import { navForUser, type NavItem } from "@/components/app-shell/nav";
import type { Role } from "@/components/status/labels";

export type TourStep = {
  /** Omit to render a centred welcome modal without highlighting a target element. */
  selector?: string;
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
  propose: "Not there? Propose a new one and use it right away while an admin reviews it.",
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
    description: "A certificate you add for yourself then goes to your manager for approval. The (?) at the top replays this guide.",
  });

  return steps;
}

/**
 * Steps inside the Add learning form. Built for the goal shown when the tour
 * starts (the tour blocks clicks, so it cannot change mid-way).
 */
export function addLearningTourSteps({
  goal,
  missing,
  memberPicker,
}: {
  goal: "exam" | "course";
  missing: MissingCertificateAction;
  memberPicker: boolean;
}): TourStep[] {
  const steps: TourStep[] = [];

  if (memberPicker) {
    steps.push({
      selector: '[data-tour="learning-member"]',
      title: "Who is learning",
      description: "Pick the member this item is for.",
    });
  }

  steps.push({
    selector: '[data-tour="learning-goal"]',
    title: "An exam or a course?",
    description:
      "An exam if a certification exam is the goal. A course if the course itself gives a certificate when finished.",
  });

  if (goal === "exam") {
    steps.push({
      selector: '[data-tour="learning-exam"]',
      title: "Which exam",
      description: `Type to search. ${MISSING_CERTIFICATE_TEXT[missing]}`,
    });
  }

  steps.push(
    {
      selector: '[data-tour="learning-course"]',
      title: "Course",
      description:
        goal === "exam"
          ? `The course used to prepare, if any. Leave it empty for self-study. ${MISSING_CERTIFICATE_TEXT[missing]}`
          : `The course being taken. ${MISSING_CERTIFICATE_TEXT[missing]}`,
    },
    {
      selector: '[data-tour="learning-status"]',
      title: "Status",
      description: "Not started, In progress (with a %) or Completed. Update it as the learning moves on.",
    },
    {
      selector: '[data-tour="learning-planned"]',
      title: "Planned date",
      description: "When the exam or the course end is planned. Leave it empty if not known yet.",
    },
    {
      selector: '[data-tour="form-save"]',
      title: "Save",
      description:
        "It shows on the Learning tab. When it is finished, add its certificate from that row's menu. The (?) at the top replays this guide.",
    },
  );

  return steps;
}

/**
 * Steps on the signed-in member's own `/skills` page. Per-skill steps (quick
 * rate, edit) need at least one rated skill on screen.
 */
export function mySkillsTourSteps(hasSkills: boolean): TourStep[] {
  const steps: TourStep[] = [
    {
      selector: '[data-tour="skills-summary"]',
      title: "Your skill profile",
      description:
        "Your average level, skills at Level 4 or higher, skills backed by a certificate, and Level 5 ratings waiting for review.",
    },
    {
      selector: '[data-tour="skills-level-guide"]',
      title: "What the levels mean",
      description:
        "From 0 (None, the default) to 5 (SME / Expert). A linked certificate marks levels 1–4 as Certified; Level 5 needs your manager's review.",
    },
    {
      selector: '[data-tour="skills-rate"]',
      title: "Rate your skills",
      description: hasSkills
        ? "Pick several skills across domains and set a level for each in one go."
        : "Pick skills from the catalogue and set a level for each.",
    },
  ];

  if (hasSkills) {
    steps.push(
      {
        selector: '[data-tour="skills-quick-rate"]',
        title: "Change a level",
        description: "Click a number to save a new level at once. Choosing 5 sends it to your manager for review.",
      },
      {
        selector: '[data-tour="skills-edit"]',
        title: "Back it up",
        description: "Edit a skill to add your years of experience, what you have done with it, and a link or file as evidence.",
      },
    );
  }

  steps.push({
    selector: '[data-tour="skills-tour"]',
    title: "Need this again?",
    description: "This button replays the tour.",
  });

  return steps;
}
