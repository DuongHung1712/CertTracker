import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MemberProfileCard } from "./member-profile-card";
import { QuarterlyTargetCard } from "./quarterly-target-card";
import { SkillsMatrixCard } from "./skills-matrix-card";

// Copy WP6 (ux-copy-audit.md §3): every Coming soon card is a `ComingSoonCard` with the chip "Coming soon",
// a plain title and one line ending "Not available yet.", disabled controls and no fake data.
const CARDS: { name: string; element: ReactElement; title: string; description: string }[] = [
  {
    name: "QuarterlyTargetCard",
    element: <QuarterlyTargetCard />,
    title: "Quarterly goals",
    description: "Set a certificate goal for each quarter and follow it with your team. Not available yet.",
  },
];

/** Placeholder data that looks real: a status, a count, a date, an invented checklist or a value for everyone. */
const FAKE = [
  "All clear",
  "0 Pending",
  "Pending",
  "Q1 2027",
  "Q1 compliance objective",
  "Get 2 certificates in Cloud by Q1",
  "1 of 2 completed",
  "Staff engineer",
  "Lead cloud migration project",
  "Cloud Architecture",
  "Kubernetes",
  "Progress meter",
  ">SOON<",
  "Compliance copilot",
  "Specialization",
];

/** The markup of the `<section aria-label="{title} (Coming soon)">` element, up to its closing tag. */
function cardHtml(html: string, title: string): string {
  const start = html.indexOf(`<section aria-label="${title} (Coming soon)"`);
  expect(start, `ComingSoonCard "${title}" is rendered`).toBeGreaterThanOrEqual(0);
  let depth = 0;
  for (const m of html.slice(start).matchAll(/<(\/?)section\b[^>]*>/g)) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(start, start + m.index + m[0].length);
  }
  return html.slice(start);
}

describe("[copy] Coming soon cards", () => {
  it.each(CARDS)("$name is a ComingSoonCard titled $title", ({ element, title, description }) => {
    const card = cardHtml(renderToStaticMarkup(element), title);
    expect(card).toContain(`<h3 class="text-body font-semibold text-foreground">${title}</h3>`);
    expect(card).toContain("<span>Coming soon</span>");
    expect(card.match(/Coming soon</g)).toHaveLength(1);
    expect(card).toContain(`>${description}<`);
    expect(card).toContain("Not available yet.");
  });

  it.each(CARDS)("$name has no enabled control", ({ element, title }) => {
    const card = cardHtml(renderToStaticMarkup(element), title);
    expect(card, "a Coming soon card links nowhere").not.toMatch(/<a\s/);
    for (const [tag] of card.matchAll(/<(?:input|button|textarea|select)\b[^>]*>/g)) {
      expect(tag, tag).toMatch(/\sdisabled=""/);
      expect(tag, tag).toContain('aria-disabled="true"');
    }
  });

  it.each(CARDS)("$name shows no fake data", ({ element }) => {
    const html = renderToStaticMarkup(element);
    for (const fake of FAKE) expect(html, fake).not.toContain(fake);
  });

  it("the profile card states experience in plain words, not tenure, and omits Focus area", () => {
    const html = renderToStaticMarkup(
      <MemberProfileCard fullName="Lê Minh Châu" teamName="Team Cloud" careerRoleName="Engineer" yoeYears={3} />,
    );
    expect(html).toContain("3 years of experience");
    expect(html).not.toContain("tenure");
    expect(html).not.toContain("Focus area");
    expect(html).not.toContain("Not available yet");
  });
});

describe("SkillsMatrixCard (live)", () => {
  it("renders empty state linking to /skills without 'My skills' in link text or returned pill (ER4)", () => {
    const html = renderToStaticMarkup(<SkillsMatrixCard />);
    expect(html).toContain("My skills");
    expect(html).toContain("No skills rated yet");
    expect(html).toContain("certified status");
    expect(html).not.toMatch(/\bverified\b/i);
    expect(html).toContain('href="/skills"');
    expect(html).toContain("Rate skills");
    expect(html).not.toContain("Coming soon");
    expect(html).not.toContain("returned for changes");
    const linkMatches = [...html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)].map((m) => m[1]);
    expect(linkMatches.length).toBeGreaterThan(0);
    for (const linkInner of linkMatches) {
      expect(linkInner.toLowerCase()).not.toContain("my skills");
    }
  });

  it("renders populated counts in a divide-x strip without bordered child boxes, plus returned pill link (HP4, HP5)", () => {
    const html = renderToStaticMarkup(
      <SkillsMatrixCard
        summary={{
          totalSkills: 16,
          certifiedCount: 2,
          pendingReviewCount: 1,
          returnedCount: 2,
          averageLevel: 3.4,
        }}
      />,
    );
    expect(html).toContain("16");
    expect(html).toContain("3.4");
    expect(html).toContain("2");
    expect(html).toContain("1");
    expect(html).toMatch(/<dl[^>]*divide-x/);
    const dlMatch = /<dl\b[^>]*>([\s\S]*?)<\/dl>/.exec(html);
    expect(dlMatch).not.toBeNull();
    for (const divTag of dlMatch![1].matchAll(/<div\b[^>]*>/g)) {
      expect(divTag[0]).not.toMatch(/\bborder\b/);
    }
    const pillLink = [...html.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/g)]
      .map((m) => m[0])
      .find((tag) => tag.includes("2 skills returned for changes"));
    expect(pillLink).toBeDefined();
    expect(pillLink).toContain('href="/skills?status=returned"');
    expect(pillLink).toContain('aria-label="2 skills returned for changes"');
    expect(pillLink).toContain("rounded-full");
    expect(pillLink).toContain("focus-visible:ring-2");
    expect(pillLink).toContain("→");
    expect(html).toContain("View skills");
    const linkMatches = [...html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)].map((m) => m[1]);
    for (const linkInner of linkMatches) {
      expect(linkInner.toLowerCase()).not.toContain("my skills");
    }
  });

  it("uses singular '1 skill' / plural '3 skills' returned for changes and hides pill when returnedCount is 0 (E3, E4)", () => {
    const one = renderToStaticMarkup(
      <SkillsMatrixCard
        summary={{ totalSkills: 5, certifiedCount: 1, pendingReviewCount: 0, returnedCount: 1, averageLevel: 2.5 }}
      />,
    );
    expect(one).toContain("1 skill returned for changes");
    expect(one).not.toContain("1 skills");

    const three = renderToStaticMarkup(
      <SkillsMatrixCard
        summary={{ totalSkills: 5, certifiedCount: 1, pendingReviewCount: 0, returnedCount: 3, averageLevel: 2.5 }}
      />,
    );
    expect(three).toContain("3 skills returned for changes");

    const zero = renderToStaticMarkup(
      <SkillsMatrixCard
        summary={{ totalSkills: 5, certifiedCount: 1, pendingReviewCount: 0, returnedCount: 0, averageLevel: 2.5 }}
      />,
    );
    expect(zero).not.toContain("returned for changes");
    expect(zero).not.toContain("rounded-full");
  });
});
