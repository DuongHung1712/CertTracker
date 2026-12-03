# Product Tour — design (short)

Date: 2026-12-03 · Size: small change · Decision: #77 (to add)

## Intent

New users (first sign-in after `/set-password`) get a 5–7 step, ~30 s guided tour that points at the real UI, by role.
Seen-state lives in the DB so it does not come back on another device or browser. It **replaces** the cookie-based
"User guide" card (`src/features/guide/`).

## Goals / non-goals

- Goals: auto-start once on `/dashboard`; Skip / Back / Next / Done; replay from the user menu; matches Classic / Vault / Nordic and dark mode; works on mobile.
- Non-goals: per-page tours, tour analytics, Vietnamese copy (English UI first, decision #51), admin reset of other users' tour.
- Anti-goals: a tour that breaks (blank highlight) when a target is hidden; letting a member write their own `profiles` row (would allow changing `role`).

## Approaches

- **A. driver.js — chosen.** Small, MIT, framework-free; scrolling, repositioning, keyboard built in; steps without an element render centred. Cost: one dependency.
- B. Own React spotlight overlay: no dependency, but 200–300 lines of positioning/focus/resize code that driver.js already gets right.
- C. Dialog stepper without highlight: least code, but cannot show *where* things are — no better than the card it replaces.

## Design

**Data.** Migration `20261203000001_onboarding_tour.sql`:
- `alter table public.profiles add column onboarding_completed_at timestamptz` (null = not seen). Existing users stay null, so they see the tour once *(my call: it is new, and replaces their guide card)*.
- `public.complete_onboarding()` — `security definer`, `set search_path = public`, updates only `onboarding_completed_at = coalesce(onboarding_completed_at, now())` where `user_id = auth.uid()`. `revoke execute … from public, anon; grant … to authenticated`. No new update policy on `profiles`.
- pgTAP `supabase/tests/database/42_onboarding_tour.test.sql`: member sets only own row; second call keeps the first timestamp; member still cannot `update profiles` directly; anon cannot execute. Then `pnpm db:types`.

**Server.** `getCurrentUser` also selects `onboarding_completed_at` → `onboardingCompleted: boolean`.
`src/features/tour/actions.ts`: `completeOnboarding(): Promise<Result<null>>` calls the RPC via `lib/supabase/server.ts`.

**Client.** `src/features/tour/`:
- `steps.ts` — `tourSteps(role, hasMember)` built from `navForUser`, so a step exists only when its nav item does (e.g. "Skill reviews" label for admin/manager without a member, no `/me` / `/goals`).
  - Member: welcome + dashboard → My learning → My skills (score 1–5, evidence, Level 5 review) → Quarterly goals + Catalogue → User menu (style, dark mode, replay).
  - Manager/Admin: same, plus Members, Skill reviews (Level 5 queue, member switcher), Team learning.
- `components/product-tour.tsx` — client, mounted on `/dashboard` with `{ role, hasMember, autoStart }`. `autoStart = !onboardingCompleted || ?tour=1`. On start, a step whose `[data-tour=…]` is missing or not visible (mobile sidebar closed) drops `element` and shows centred. On destroy (Done, Skip, Esc, overlay click) → `completeOnboarding()` fire-and-forget (idempotent); `?tour=1` removed with `router.replace("/dashboard")`, as the guide does today. `animate` off under `prefers-reduced-motion`.
- Targets: `data-tour="nav-<href>"` on each sidebar link (one line in `AppSidebar`), `data-tour="user-menu"` on the menu trigger, `data-tour="dashboard"` on the dashboard header.
- Theme: import `driver.js/dist/driver.css`, override `.driver-popover*` in `globals.css` with `--popover`, `--popover-foreground`, `--primary`, `--border`, `--radius`.

**Menu.** "User guide" → "Take a quick tour", link `/dashboard?tour=1`.

**Remove.** `src/features/guide/` (card, content, cookies, storage, test), `guide` props in the three dashboard views and `dashboard/page.tsx`, the regex in `admin-copy.test.ts`. Old guide cookies just expire.

## Tests

Vitest: `tourSteps` per role / hasMember; `ProductTour` starts when not completed, not when completed, starts on `?tour=1`, calls `completeOnboarding` on destroy (driver.js mocked). pgTAP as above. Then lint, typecheck, `pnpm test`, `pnpm test:db`.

## Left to the builder

Exact step copy; popover CSS details; whether the dashboard header target is the `PageHeader` or the first KPI row.
Rollout: migration needs `supabase db push` on production before merge to `main` (owner step).
