import { SKILL_CATEGORIES } from "./schema";
import type {
  Skill,
  SkillCategory,
  SkillFilterOptions,
  SkillLevel,
  SkillSortOption,
  SkillStats,
  VerificationStatus,
} from "./types";
import { todayVn } from "@/lib/dates";
import { foldText } from "@/lib/text";

const VERIFICATION_STATUSES: readonly VerificationStatus[] = ["certified", "self_assessed", "pending_review", "returned"];

/** Narrows a `member_skills.verification_status` string; unknown values read as self-rated. */
export function toVerificationStatus(value: string | null | undefined): VerificationStatus {
  return VERIFICATION_STATUSES.find((status) => status === value) ?? "self_assessed";
}

/**
 * Resolves effective verification status from DB state and live certificate proof.
 * Never trusts DB "certified" for levels 0-4 without valid proof, preserves Level 5
 * pending review, and normalizes stale pre-migration pending_review rows below Level 5.
 */
export function resolveSkillVerification({
  currentLevel,
  dbStatus,
  hasCertifiedProof,
}: {
  currentLevel: SkillLevel;
  dbStatus: VerificationStatus;
  hasCertifiedProof: boolean;
}): VerificationStatus {
  if (dbStatus === "returned") return "returned";
  if (dbStatus === "pending_review") {
    if (currentLevel === 5) return "pending_review";
    return currentLevel > 0 && hasCertifiedProof ? "certified" : "self_assessed";
  }
  if (currentLevel === 5 && dbStatus === "certified") return "certified";
  if (currentLevel > 0 && hasCertifiedProof) return "certified";
  return "self_assessed";
}

/**
 * Applies a new level. Level 5 needs manager review (unless already endorsed at Level 5);
 * otherwise a linked certificate keeps levels 1-4 certified and anything else is self-assessed.
 * Re-rating clears any prior return note.
 */
export function rateSkill(skill: Skill, level: SkillLevel, today: string = todayVn()): Skill {
  const keepEndorsed = level === 5 && skill.currentLevel === 5 && skill.verification === "certified";
  const verification: VerificationStatus =
    level === 5
      ? keepEndorsed
        ? "certified"
        : "pending_review"
      : level > 0 && skill.certifiedProof
        ? "certified"
        : "self_assessed";
  return {
    ...skill,
    currentLevel: level,
    verification,
    lastEvaluatedAt: today,
    reviewNote: undefined,
    ...(keepEndorsed ? {} : { reviewedByName: undefined, reviewedAt: undefined }),
  };
}

export function categoryLabel(category: SkillCategory): string {
  return SKILL_CATEGORIES.find((c) => c.id === category)?.label ?? category;
}

/** Trims and collapses internal whitespace for clean skill display text. */
export function normalizeSkillText(value: string | null | undefined): string {
  if (!value) return "";
  return value.trim().replace(/\s+/g, " ");
}

/** Normalizes a skill search query (case-, diacritic-, and whitespace-insensitive). */
export function normalizeSkillQuery(query: string): string {
  return foldText(query);
}

/** Returns true when a skill matches a search query across name, code, description, and linked certificate. */
export function matchesSkillQuery(skill: Skill, query: string): boolean {
  const normalized = normalizeSkillQuery(query);
  if (!normalized) return true;

  const haystack = foldText(
    `${skill.name} ${skill.code} ${skill.description} ${skill.certifiedProof?.certificateName ?? ""} ${skill.certifiedProof?.certificateCode ?? ""}`,
  );
  return haystack.includes(normalized);
}

/**
 * Calculates a summary of metrics for rated skills (Level 1–5; default Level 0 is excluded from averages/totals).
 */
export function calculateSkillStats(skills: Skill[]): SkillStats {
  const rated = skills.filter((s) => s.currentLevel > 0);
  const total = rated.length;
  if (total === 0) {
    return {
      totalSkills: 0,
      certifiedCount: 0,
      selfAssessedCount: 0,
      pendingReviewCount: 0,
      returnedCount: 0,
      averageLevel: 0,
      strongCount: 0,
      certifiedPercentage: 0,
    };
  }

  let certified = 0;
  let selfAssessed = 0;
  let pendingReview = 0;
  let returned = 0;
  let sumLevel = 0;
  let strong = 0;

  for (const s of rated) {
    sumLevel += s.currentLevel;
    if (s.verification === "certified") certified++;
    else if (s.verification === "self_assessed") selfAssessed++;
    else if (s.verification === "pending_review") pendingReview++;
    else if (s.verification === "returned") returned++;

    if (s.currentLevel >= STRONG_SKILL_LEVEL) strong++;
  }

  const averageLevel = Math.round((sumLevel / total) * 10) / 10;
  const certifiedPercentage = Math.round((certified / total) * 100);

  return {
    totalSkills: total,
    certifiedCount: certified,
    selfAssessedCount: selfAssessed,
    pendingReviewCount: pendingReview,
    returnedCount: returned,
    averageLevel,
    strongCount: strong,
    certifiedPercentage,
  };
}

/**
 * Filter skills by category, verification status, and search query.
 */
export function filterSkills(
  skills: Skill[],
  filters: Pick<SkillFilterOptions, "category" | "verification" | "query">,
): Skill[] {
  const query = normalizeSkillQuery(filters.query);

  return skills.filter((skill) => {
    if (filters.category !== "all" && skill.category !== filters.category) {
      return false;
    }

    if (filters.verification !== "all" && skill.verification !== filters.verification) {
      return false;
    }

    if (query && !matchesSkillQuery(skill, query)) {
      return false;
    }

    return true;
  });
}

function compareSkillIdentity(a: Skill, b: Skill): number {
  return a.name.localeCompare(b.name) || a.code.localeCompare(b.code) || a.id.localeCompare(b.id);
}

/**
 * The rows in the order an earlier sort left them, so a level change does not move the row being edited.
 * Returns null (sort again) when a remembered row is gone or a visible row is new.
 */
export function keepRowOrder(ids: readonly string[], visible: readonly Skill[], all: readonly Skill[]): Skill[] | null {
  const byId = new Map(all.map((skill) => [skill.id, skill]));
  const remembered = new Set(ids);
  if (visible.some((skill) => !remembered.has(skill.id))) return null;
  const rows: Skill[] = [];
  for (const id of ids) {
    const skill = byId.get(id);
    if (!skill) return null;
    rows.push(skill);
  }
  return rows;
}

/**
 * Sorts skills deterministically based on sort option.
 */
export function sortSkills(skills: Skill[], sortBy: SkillSortOption): Skill[] {
  const copy = [...skills];

  switch (sortBy) {
    case "level-desc":
      return copy.sort((a, b) => b.currentLevel - a.currentLevel || compareSkillIdentity(a, b));
    case "level-asc":
      return copy.sort((a, b) => a.currentLevel - b.currentLevel || compareSkillIdentity(a, b));
    case "name-asc":
      return copy.sort(compareSkillIdentity);
    case "recent":
      return copy.sort((a, b) => b.lastEvaluatedAt.localeCompare(a.lastEvaluatedAt) || compareSkillIdentity(a, b));
    default:
      return copy;
  }
}

/**
 * Compute counts per category for the filter tabs.
 */
export function getCategoryCounts(skills: Skill[]): Record<string, number> {
  const counts: Record<string, number> = { all: skills.length };
  for (const s of skills) {
    counts[s.category] = (counts[s.category] || 0) + 1;
  }
  return counts;
}

/** Level 4 and up counts as strong: the KPI tile and the "Add proof" nudge use the same line. */
export const STRONG_SKILL_LEVEL = 4;

/** Proof matters most where a reviewer or the strong-skill count will look at it. */
export const shouldEmphasizeAddProof = (skill: Pick<Skill, "currentLevel" | "verification">): boolean =>
  skill.currentLevel >= STRONG_SKILL_LEVEL || skill.verification === "pending_review";

/** The manager's return note, only while the skill is returned; blank notes read as none. */
export const returnNote = (skill: Pick<Skill, "verification" | "reviewNote">): string | undefined =>
  skill.verification === "returned" ? skill.reviewNote?.trim() || undefined : undefined;
