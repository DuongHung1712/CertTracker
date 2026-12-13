# Product Tour Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A role-based driver.js tour that auto-starts once on `/dashboard`, stores "seen" in `profiles.onboarding_completed_at`, can be replayed from the user menu, and replaces the cookie-based User guide card.

**Architecture:** One migration adds the column plus a `security definer` RPC that only stamps the caller's own row. `getCurrentUser` exposes `onboardingCompleted`. A client `ProductTour` on the dashboard page builds steps from `navForUser`, drives driver.js, and calls a server action on close.

**Tech Stack:** Next.js 16 (read `node_modules/next/dist/docs/` before touching routing APIs), Supabase + pgTAP, Vitest + Testing Library, `driver.js@^1.14.0`.

**Spec:** `docs/superpowers/specs/2026-12-03-product-tour-design.md`

## Global Constraints

- Branch: `feat/product-tour` from `dev`. Do not commit or push until the user asks (CLAUDE.md); "Commit" steps below mean "stage and commit locally when the user has said to".
- UI text in English; code, comments, commits in English; Conventional Commits.
- No new `update` policy on `public.profiles`. The only write path is `public.complete_onboarding()`.
- Server action returns `Result<null>` from `@/lib/result` (`ok`, `err`); never throws to UI. User queries via `@/lib/supabase/server`.
- No `any`. Respect `prefers-reduced-motion` (driver `animate: false`).
- Migration file: `supabase/migrations/20261203000001_onboarding_tour.sql`; after it, `pnpm db:types`.
- Do not `db push` to production; that is an owner step before merging to `main`.

## Review Focus

1. Mobile (< 768 px) — sidebar is a closed sheet, so nav targets are not visible → those steps must render centred, not highlight an empty box. Test in Task 3 (`target not visible → step has no element`).
2. Admin/manager without a linked member → no My learning / Goals steps, and the skills step says "Skill reviews". Test in Task 2.
3. User closes with `Esc` or by clicking the overlay → counts as seen (same `onDestroyed` path). Test in Task 3.
4. Replay (`?tour=1`) for a user who already finished → tour starts, query param is removed, no error from the idempotent RPC. Tests in Tasks 1 and 3.
5. RPC failure (offline) → tour still closes; no toast loop; it simply shows again next visit. Test in Task 3.

---

### Task 1: Column, RPC, current user flag, server action

**Files:**
- Create: `supabase/migrations/20261203000001_onboarding_tour.sql`
- Create: `supabase/tests/database/42_onboarding_tour.test.sql`
- Modify: `src/types/database.ts` (generated)
- Modify: `src/features/auth/queries.ts` (select + `CurrentUser`)
- Create: `src/features/tour/actions.ts`, `src/features/tour/actions.test.ts`
- Modify: any test fixture building a `CurrentUser` that typecheck flags (add `onboardingCompleted`)

**Interfaces:**
- Produces: `CurrentUser.onboardingCompleted: boolean`; `completeOnboarding(): Promise<Result<null>>` in `@/features/tour/actions`; SQL `public.complete_onboarding() returns void`.

- [ ] **Step 1: Write the pgTAP test** `42_onboarding_tour.test.sql`, same harness as `41_ai_feature_admin.test.sql` (`pg_temp.login_as`, `pg_temp.logout`, users `42a…01` member, `42a…02` member). `select plan(6)`:
  - `has_column('public','profiles','onboarding_completed_at', …)`
  - as member 1: `select public.complete_onboarding()` → `isnt(onboarding_completed_at, null)` for member 1
  - member 2's value still `null` (check after `logout`)
  - second call as member 1 keeps the first timestamp (save it with `\gset`-free approach: store in a temp table before the second call, then `is(...)`)
  - as member 1: `update public.profiles set role='admin' where user_id = <member1>` changes 0 rows (`results_eq` on a `with u as (update … returning 1) select count(*) from u` → `0`)
  - as `anon`: `throws_ok('select public.complete_onboarding()', '42501')`
- [ ] **Step 2: Run** `pnpm test:db` → FAIL (column/function missing).
- [ ] **Step 3: Write the migration:** `alter table public.profiles add column onboarding_completed_at timestamptz;` then `create function public.complete_onboarding() returns void language sql security definer set search_path = public as $$ update public.profiles set onboarding_completed_at = coalesce(onboarding_completed_at, now()) where user_id = (select auth.uid()); $$;` then `revoke execute on function public.complete_onboarding() from public, anon; grant execute on function public.complete_onboarding() to authenticated;`
- [ ] **Step 4: Run** `supabase db reset && pnpm test:db` → all pass; `pnpm db:types`.
- [ ] **Step 5: Failing Vitest** `src/features/tour/actions.test.ts` (mock `@/lib/supabase/server` with `rpc: vi.fn()`):
  - `completeOnboarding()` calls `rpc("complete_onboarding")` and returns `{ ok: true, data: null }`
  - rpc returns `{ error: { message: "boom" } }` → returns `{ ok: false, error: "Could not save the tour status." }`
- [ ] **Step 6: Implement** `completeOnboarding` (`"use server"`), and in `getCurrentUser` select `role, member_id, onboarding_completed_at`, return `onboardingCompleted: profile?.onboarding_completed_at != null`.
- [ ] **Step 7: Run** `pnpm test src/features/tour src/features/auth && pnpm typecheck` → PASS (fix fixtures typecheck names).
- [ ] **Step 8: Commit** `feat(tour): store onboarding completion on profiles`

### Task 2: Tour steps per role

**Files:**
- Create: `src/features/tour/steps.ts`, `src/features/tour/steps.test.ts`
- Modify: `src/components/app-shell/app-sidebar.tsx` (add `data-tour={\`nav-${item.href}\`}` on the `Link` passed to `SidebarMenuButton`)
- Modify: `src/components/app-shell/user-menu.tsx` (add `data-tour="user-menu"` on the trigger `Button`)

**Interfaces:**
- Consumes: `navForUser(role, hasMember)` from `@/components/app-shell/nav`.
- Produces: `type TourStep = { selector: string; title: string; description: string }` and `tourSteps(role: Role, hasMember: boolean): TourStep[]`.

Step order and copy (builder may polish wording, keep meaning):
1. `#main-content` — "Welcome to CertTracker" / "Your dashboard: certificates expiring soon and your learning progress." (admin/manager: "…your team's certificates, expiries and progress.")
2. `[data-tour="nav-/me"]` — "My learning" / "Submit certificates and track your courses."
3. `[data-tour="nav-/skills"]` — label from nav ("My skills" or "Skill reviews"). Member text: "Rate your skills 1–5, attach a link or file as evidence, and send Level 5 for review." Skill reviews text: "Review Level 5 requests and switch between members."  When the user has a member *and* is admin/manager, append " Managers also review Level 5 requests here."
4. `[data-tour="nav-/goals"]` — "Quarterly goals" / "Your goals for this quarter."
5. `[data-tour="nav-/courses"]` — "Catalogue" / "Every certificate and course you can work towards."
6. admin/manager only: `nav-/members` "Members", `nav-/records` "Team learning".
7. `[data-tour="user-menu"]` — "Your menu" / "Change the visual style (Classic, Vault, Nordic), dark mode, or take this tour again."

A nav step is included only if `navForUser` returns its href; title = that item's `label`.

- [ ] **Step 1: Failing tests** in `steps.test.ts`:
  - member + hasMember → selectors `["#main-content","[data-tour=\"nav-/me\"]","[data-tour=\"nav-/skills\"]","[data-tour=\"nav-/goals\"]","[data-tour=\"nav-/courses\"]","[data-tour=\"user-menu\"]"]`
  - admin, hasMember false → contains no `nav-/me` / `nav-/goals`; skills step title `"Skill reviews"`; contains `nav-/members` and `nav-/records`
  - manager, hasMember true → skills title `"My skills"`, includes members and records
  - every role: first selector `#main-content`, last `[data-tour="user-menu"]`, length ≤ 8
- [ ] **Step 2: Run** `pnpm test src/features/tour/steps` → FAIL.
- [ ] **Step 3: Implement** `tourSteps` and add the two `data-tour` attributes.
- [ ] **Step 4: Run** `pnpm test src/features/tour src/components/app-shell` → PASS.
- [ ] **Step 5: Commit** `feat(tour): role-based tour steps and targets`

### Task 3: ProductTour component, theming, menu, replace User guide

**Files:**
- Create: `src/features/tour/components/product-tour.tsx`, `product-tour.test.tsx`
- Modify: `package.json` (`pnpm add driver.js`)
- Modify: `src/app/globals.css` (driver popover overrides)
- Modify: `src/app/(app)/dashboard/page.tsx`, `page.test.tsx`
- Modify: `src/features/dashboard/components/{member,manager,admin}/*-dashboard-view.tsx` (drop `guide` prop and `UserGuideCard`)
- Modify: `src/features/dashboard/components/admin/admin-copy.test.ts` (regex at line ~223 without `guide=`)
- Modify: `src/components/app-shell/user-menu.tsx` (+ `user-menu.test.tsx`)
- Delete: `src/features/guide/` (whole folder)
- Modify: `docs/decisions.md` (add #77), `CLAUDE.md` status line

**Interfaces:**
- Consumes: `tourSteps`, `completeOnboarding`, `CurrentUser.onboardingCompleted`.
- Produces: `ProductTour({ role, hasMember, autoStart }: { role: Role; hasMember: boolean; autoStart: boolean }): null`.

Behaviour: when `autoStart`, in a `useEffect` build `driver({ steps, showProgress: true, animate: !matchMedia("(prefers-reduced-motion: reduce)").matches, nextBtnText: "Next", prevBtnText: "Back", doneBtnText: "Done", onPopoverRender: add a "Skip tour" button to the footer that calls `driverObj.destroy()`, onDestroyed: () => { void completeOnboarding(); if on ?tour=1 → router.replace("/dashboard", { scroll: false }) } })` and `drive()`. For each step: `el = document.querySelector(selector)`; if `!el || el.getClientRects().length === 0` → step without `element` (centred). Guard with a ref so StrictMode's double effect does not start two tours; destroy on unmount. Ignore the action's `Result` (a failure only means the tour shows again next visit).

- [ ] **Step 1: Failing tests** `product-tour.test.tsx` (`vi.mock("driver.js")` returning `{ drive, destroy }` and capturing the config; mock `@/features/tour/actions`, `next/navigation`):
  - `autoStart=false` → `driver` not called
  - `autoStart=true` with `#main-content` in the DOM → `drive` called once; first step has `element: "#main-content"`
  - target not in DOM (e.g. no sidebar) → that step has no `element` key
  - calling captured `onDestroyed()` → `completeOnboarding` called once
  - `completeOnboarding` resolves `{ ok: false, error }` → no throw, no second `drive`
  - rendering in `<StrictMode>` → `drive` called once
- [ ] **Step 2: Run** `pnpm test src/features/tour/components` → FAIL.
- [ ] **Step 3: Implement** after `pnpm add driver.js`; import `driver.js/dist/driver.css` in the component. In `globals.css` override `.driver-popover` (`background: var(--popover); color: var(--popover-foreground); border: 1px solid var(--border); border-radius: var(--radius)`), `.driver-popover-title`, `.driver-popover-description`, `.driver-popover-footer button` (primary: `var(--primary)` / `var(--primary-foreground)`), `.driver-popover-arrow` colour to `var(--popover)`. Give the title `aria-live="polite"` in `onPopoverRender`.
- [ ] **Step 4: Dashboard page:** read `tour` from `searchParams` like `guide` today; `autoStart = !user.onboardingCompleted || tour === "1"`; render `<ProductTour role={user.role} hasMember={user.memberId != null} autoStart={autoStart} />` alongside each branch's view (fragment). Remove cookie/guide code. Update `page.test.tsx`: drop the `next/headers` cookie mock if unused, add `onboardingCompleted` to the mocked user, mock `@/features/tour/components/product-tour` and assert it gets `autoStart` false when completed and true with `?tour=1`.
- [ ] **Step 5: Menu:** item "User guide" → "Take a quick tour", `href="/dashboard?tour=1"` (keep an icon from lucide, e.g. `Compass` or `Sparkles`). Update `user-menu.test.tsx`.
- [ ] **Step 6: Remove** `src/features/guide/`, `guide` props and imports in the three views, fix `admin-copy.test.ts`. `grep -rn "features/guide\|guideProps\|guide=1" src e2e` → no hits.
- [ ] **Step 7: Docs:** decision #77 in `docs/decisions.md` (tour replaces User guide; state in DB via `complete_onboarding()` RPC, no profile update policy; driver.js). Update CLAUDE.md status line: product tour on `feat/product-tour`, migration `20261203000001` not `db push`ed.
- [ ] **Step 8: Verify** `pnpm lint && pnpm typecheck && pnpm test && pnpm test:db` → all green. Then `pnpm dev` and check in the browser: new seed user sees the tour on `/dashboard`; Done → reload → no tour; menu → tour again; mobile width → nav steps centred; Classic / Vault / Nordic × light/dark popover readable. Run `graphify update .`.
- [ ] **Step 9: Commit** `feat(tour): product tour replaces user guide card`
