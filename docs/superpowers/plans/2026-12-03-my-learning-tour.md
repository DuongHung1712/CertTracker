# My learning Tour Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A tour on `/me` that shows how to add a certificate by hand and with AI, on top of one shared tour mechanism (`profiles.tours_seen`) that the dashboard tour also uses.

**Architecture:** Migration `20261203000001` (not on production) is rewritten: `tours_seen text[]` + RPC `mark_tour_seen(p_tour)` replace `onboarding_completed_at` + `complete_onboarding()`. `ProductTour` becomes generic (`tour`, `steps`, `autoStart`); each page builds its steps with a pure function and decides `autoStart` on the server.

**Tech Stack:** Next.js 16, Supabase + pgTAP, Vitest + Testing Library, driver.js 1.14 (already installed).

**Spec:** `docs/superpowers/specs/2026-12-03-my-learning-tour-design.md` (builds on `2026-12-03-product-tour-design.md`)

## Global Constraints

- Branch `feat/product-tour` (product tour already committed as `e2f928a`). Commit only when the user says so.
- Tour ids are exactly `"dashboard"` and `"my-learning"`; the SQL check and the TS type must list the same two.
- Only write path to `tours_seen` is `public.mark_tour_seen`; no `update` policy on `profiles`.
- Server Action returns `Result<null>`, validates input with Zod; user queries via `@/lib/supabase/server`.
- UI text English; AI step appears only when `aiReaderEnabled` is true.
- No `any`. Do not `db push` to production.

## Review Focus

1. `/me?tab=learning` opened first → "Add certificate" button not rendered → step must be centred, not broken. Test in Task 3 (`ProductTour` already covers missing targets; add a page-level assertion that steps still include the add-certificate selector so the fallback applies).
2. Admin/manager without a member on `/me` → page returns the "not linked" state → no tour. Test in Task 3.
3. A tampered call `completeTour("anything")` → rejected before the RPC; SQL also raises `22023`. Tests in Task 1.
4. Dashboard tour must keep working after the storage switch (seen → no auto-start; `?tour=1` → start). Test in Task 2 (`dashboard/page.test.tsx`).
5. Finishing the `/me` tour must not mark the dashboard tour as seen (and the reverse). Test in Task 1 (pgTAP) and Task 2 (`ProductTour` passes its own `tour`).

---

### Task 1: Shared tour storage (`tours_seen`, `mark_tour_seen`, `completeTour`)

**Files:**
- Modify: `supabase/migrations/20261203000001_onboarding_tour.sql` (rewrite)
- Modify: `supabase/tests/database/42_onboarding_tour.test.sql` (rewrite)
- Modify: `src/types/database.ts` (regenerate with `pnpm db:types`)
- Modify: `src/features/auth/queries.ts`
- Create: `src/features/tour/schema.ts`
- Modify: `src/features/tour/actions.ts`, `actions.test.ts`
- Modify: `src/app/(app)/dashboard/page.tsx` (+ its test fixture) only as far as the renamed field requires

**Interfaces:**
- Produces: `type TourId = "dashboard" | "my-learning"` and `tourIdSchema` (`z.enum`) and `TOUR_PATH: Record<TourId, string>` = `{ dashboard: "/dashboard", "my-learning": "/me" }` in `src/features/tour/schema.ts`; `completeTour(tour: unknown): Promise<Result<null>>` in `actions.ts`; `CurrentUser.toursSeen: string[]`; SQL `public.mark_tour_seen(p_tour text) returns void`.

- [ ] **Step 1: Rewrite pgTAP 42** (`plan(7)`), same harness as now:
  - `has_column('public','profiles','tours_seen', …)`; `hasnt_column(… 'onboarding_completed_at' …)`
  - member 1 `mark_tour_seen('dashboard')` → own `tours_seen = '{dashboard}'`
  - member 2 `tours_seen = '{}'`
  - member 1 calls `'dashboard'` again, then `'my-learning'` → `'{dashboard,my-learning}'` (no duplicate)
  - `throws_ok($$select public.mark_tour_seen('nope')$$, '22023')` as member 1
  - member 1 direct `update profiles set role='admin'` → 0 rows (keep the existing `results_eq`)
  - anon `throws_ok(…, '42501')`
  (Adjust `plan(n)` to the final count.)
- [ ] **Step 2: Rewrite the migration:** column `tours_seen text[] not null default '{}'`; function `mark_tour_seen(p_tour text)` `language plpgsql security definer set search_path = public`: `if p_tour not in ('dashboard','my-learning') then raise exception 'unknown tour %', p_tour using errcode = '22023'; end if;` then `update public.profiles set tours_seen = array_append(tours_seen, p_tour) where user_id = (select auth.uid()) and not (p_tour = any(tours_seen));`. Revoke from `public, anon`; grant to `authenticated`. No `onboarding_completed_at`, no `complete_onboarding`.
- [ ] **Step 3: Run** `pnpm exec supabase db reset`, then `pnpm test:db` → all files pass; `pnpm db:types`.
- [ ] **Step 4: Failing Vitest** in `actions.test.ts` (mock `@/lib/supabase/server` `rpc`, `next/cache` `revalidatePath`):
  - `completeTour("my-learning")` → `rpc("mark_tour_seen", { p_tour: "my-learning" })`, `revalidatePath("/me")`, returns `{ ok: true, data: null }`
  - `completeTour("dashboard")` → `revalidatePath("/dashboard")`
  - `completeTour("nope")` → `{ ok: false, error: "Unknown tour." }`, `rpc` not called
  - rpc error → `{ ok: false, error: "Could not save the tour status." }`, no revalidate
- [ ] **Step 5: Implement** `schema.ts`, `completeTour` (replaces `completeOnboarding`), and in `getCurrentUser` select `tours_seen` and return `toursSeen: profile?.tours_seen ?? []` (replaces `onboardingCompleted`). In `dashboard/page.tsx` use `!user.toursSeen.includes("dashboard")`; update the page test fixture.
- [ ] **Step 6: Run** `pnpm test src/features/tour src/app/(app)/dashboard && pnpm typecheck` → PASS (fix any `CurrentUser` fixture typecheck flags).
- [ ] **Step 7: Commit** `refactor(tour): one tours_seen list for every tour`

### Task 2: Generic `ProductTour` and step builders

**Files:**
- Modify: `src/features/tour/steps.ts`, `steps.test.ts`
- Modify: `src/features/tour/components/product-tour.tsx`, `product-tour.test.tsx`
- Modify: `src/app/(app)/dashboard/page.tsx`, `page.test.tsx`

**Interfaces:**
- Consumes: `TourId`, `completeTour` (Task 1).
- Produces: `dashboardTourSteps(role: Role, hasMember: boolean): TourStep[]` (today's `tourSteps`, renamed); `myLearningTourSteps(aiReaderEnabled: boolean): TourStep[]`; `ProductTour({ tour, steps, autoStart }: { tour: TourId; steps: TourStep[]; autoStart: boolean })`.

`myLearningTourSteps` selectors and titles, in order (copy from the spec, builder may polish):
1. `[data-tour="tab-certificates"]` "Your certificates"
2. `[data-tour="add-certificate"]` "Add a certificate by hand"
3. only if `aiReaderEnabled`: `[data-tour="add-certificate"]` "Or let AI fill it"
4. `[data-tour="tab-learning"]` "Courses and exams you are working on"
5. `[data-tour="my-learning-tour"]` "Need this again?"

- [ ] **Step 1: Failing tests:**
  - `steps.test.ts`: existing tests call `dashboardTourSteps`; `myLearningTourSteps(false)` → 4 selectors in the order above without step 3, and no description contains `"AI"`; `myLearningTourSteps(true)` → 5 steps, step 3 title `"Or let AI fill it"`.
  - `product-tour.test.tsx`: render with `tour="my-learning"`, `steps={[…]}`; `onDestroyed()` → `completeTour` called with `"my-learning"`; with `usePathname` mocked to `/me` and `?tour=1` → `replace("/me", { scroll: false })`. Keep the existing StrictMode, reduced-motion, hidden-target and `disableActiveInteraction` tests (adapted to the new props).
  - `dashboard/page.test.tsx`: mocked `ProductTour` receives `tour: "dashboard"`; `autoStart` false when `toursSeen: ["dashboard"]`, true when `toursSeen: ["my-learning"]`, true with `?tour=1`.
- [ ] **Step 2: Run** `pnpm test src/features/tour src/app/(app)/dashboard` → FAIL.
- [ ] **Step 3: Implement:** `ProductTour` no longer imports `tourSteps` or takes `role/hasMember`; it maps the given `steps` (same visible-target fallback), calls `completeTour(tour)` on destroy, and replaces `${pathname}` (from `usePathname`) when `?tour=1`. Dashboard page passes `tour="dashboard" steps={dashboardTourSteps(user.role, user.memberId != null)}`.
- [ ] **Step 4: Run** the same tests → PASS; `pnpm typecheck`.
- [ ] **Step 5: Commit** `refactor(tour): ProductTour takes its steps and tour id`

### Task 3: `/me` tour, targets and header button

**Files:**
- Modify: `src/features/learning/components/learning-tabs.tsx` (`data-tour="tab-certificates"` / `"tab-learning"` on the two `TabsTrigger`s)
- Modify: `src/features/records/components/records-table.tsx:~608` (`data-tour="add-certificate"` on the "Add certificate" `Button`)
- Create: `src/features/tour/components/tour-replay-button.tsx`
- Modify: `src/app/(app)/me/page.tsx`; Create or modify: `src/app/(app)/me/page.test.tsx` (follow the mocking style of `dashboard/page.test.tsx`)
- Modify: `docs/decisions.md` (new #78), `CLAUDE.md` status line

**Interfaces:**
- Consumes: `ProductTour`, `myLearningTourSteps`, `CurrentUser.toursSeen`.
- Produces: `TourReplayButton({ href, label }: { href: string; label: string })` — `Button variant="ghost" size="sm"` rendered as `Link` (Base UI `render` prop), `CircleHelp` icon, `data-tour="my-learning-tour"`; label text hidden below `sm` with the label kept as `aria-label`.

- [ ] **Step 1: Failing tests** in `me/page.test.tsx` (mock data loaders, `ProductTour`, `isAiReaderEnabled`):
  - member, `toursSeen: []` → `ProductTour` gets `tour: "my-learning"`, `autoStart: true`, steps from `myLearningTourSteps(aiReaderEnabled)` (assert step count 4 with AI off, 5 with AI on)
  - `toursSeen: ["my-learning"]` → `autoStart: false`; with `searchParams { tour: "1" }` → `true`
  - `memberId: null` → `ProductTour` not rendered and no "How to add a certificate" link
  - header has a link "How to add a certificate" with `href="/me?tour=1"`
  - Plus small render tests: `learning-tabs` triggers carry the two `data-tour` values; records table "Add certificate" button carries `data-tour="add-certificate"` (add to the existing test files of those components).
- [ ] **Step 2: Run** `pnpm test src/app/(app)/me src/features/learning src/features/records` → FAIL.
- [ ] **Step 3: Implement:** attributes, `TourReplayButton`, and in `me/page.tsx` read `tour` from `searchParams`; `PageHeader.actions` = the replay button plus `ExportLinks` for members (keep the existing member-only rule for exports); render `<ProductTour tour="my-learning" steps={myLearningTourSteps(aiReaderEnabled)} autoStart={…} />` only in the linked-member branch.
- [ ] **Step 4: Docs:** decision #78 — `tours_seen text[]` + `mark_tour_seen(p_tour)` replace `onboarding_completed_at` + `complete_onboarding()` from #77 (migration `20261203000001` rewritten before reaching production); `/me` tour explains manual and AI add, AI step only when the reader is on. Update the CLAUDE.md status line for the product tour.
- [ ] **Step 5: Verify** `pnpm exec eslint src`, `pnpm typecheck`, `pnpm test`, `pnpm test:db` → green. Browser (`pnpm dev`, seed `member@certtracker.test`): `/me` first visit starts the tour (4 steps with AI off); Done → reload → no tour; dashboard tour still seen; header button replays; `/me?tab=learning&tour=1` → add-certificate steps centred; turn AI on locally (Settings as admin, `AI_TRANSPORT=fake`) → 5 steps; mobile width readable.
- [ ] **Step 6: Commit** `feat(tour): My learning tour for adding certificates by hand or with AI`
