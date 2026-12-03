# My learning tour — design (short)

Date: 2026-12-03 · Size: small change · Builds on: Product Tour (`2026-12-03-product-tour-design.md`, decision #77)

## Intent

Members do not know how to add a certificate. A short tour on `/me` shows where to add one and the two ways to fill it:
by hand, or by dropping the file so AI fills the form. It also shows where courses live and how a finished course
becomes a certificate.

## Goals / non-goals

- Goals: auto-start once on the first visit to `/me`; replay from a header button; AI step only when the AI reader is on; same look and controls as the dashboard tour.
- Non-goals: opening the Add sheet from the page tour; tours on other pages; Vietnamese copy. (Pointing at fields inside the sheet was later added as its own tour; see the addendum at the end and decision #79.)
- Anti-goals: describing an AI button the member cannot see (AI is off in production until WBS 1.8); a second, different tour mechanism.

## Approaches

- **A. Tour on the page — chosen.** Points at tabs and the Add button; the popover text explains manual vs AI. Reuses the dashboard tour.
- B. Tour inside the Add sheet: the sheet is a modal dialog with a focus trap, so driver.js popovers outside it may not be clickable; must wait for the sheet and close it on Skip. 2–3× the code for little gain.

## Design

**Storage — one mechanism for every tour (my call).** Migration `20261203000001_onboarding_tour.sql` is not on production yet, so it is changed in place instead of adding a second migration:
- `profiles.tours_seen text[] not null default '{}'` replaces `onboarding_completed_at`.
- `public.mark_tour_seen(p_tour text)` — `security definer`, `set search_path = public`; raises `22023` unless `p_tour in ('dashboard', 'my-learning')`; `tours_seen = array_append(tours_seen, p_tour)` only when not already present, for `auth.uid()`. Grants as before (authenticated only). `complete_onboarding()` is removed.
- pgTAP 42 is rewritten for the new function: own row only; idempotent (no duplicate entry); unknown tour id raises; member still cannot `update profiles`; anon cannot execute.
- `CurrentUser.toursSeen: string[]` replaces `onboardingCompleted`.

**Code — generalise, don't copy.**
- `type TourId = "dashboard" | "my-learning"`.
- `completeTour(tour: TourId): Promise<Result<null>>` replaces `completeOnboarding`; Zod-validates `tour`; `revalidatePath` of that tour's page (`/dashboard` or `/me`).
- `ProductTour({ tour, steps, autoStart })` takes ready steps (no role logic inside); on destroy calls `completeTour(tour)` and strips `?tour=1` from the current path (`usePathname`).
- `tourSteps(role, hasMember)` becomes `dashboardTourSteps`; new `myLearningTourSteps(aiReaderEnabled: boolean)` in `src/features/tour/steps.ts`.

**`/me` steps** (copy may be polished, keep meaning):
1. `[data-tour="tab-certificates"]` — "Your certificates": exams passed and course certificates, with their approval status.
2. `[data-tour="add-certificate"]` — "Add a certificate by hand": pick it from the catalogue, fill the dates, attach the file or a link as evidence, then Save. Your manager approves it.
3. *(only if AI is on)* `[data-tour="add-certificate"]` — "Or let AI fill it": in the Add form, drop the certificate PDF or image at the top; AI fills the form. Check every field before you Save.
4. `[data-tour="tab-learning"]` — "Courses and exams you are working on": add them with Add learning; when one is done, use its row menu → Add certificate.
5. `[data-tour="my-learning-tour"]` — "Need this again?": the button replays the tour.

Targets: `data-tour` on the two `TabsTrigger`s in `learning-tabs.tsx`, on the "Add certificate" button in `records-table.tsx`, and on the new header button. A target that is not rendered (e.g. page opened on `?tab=learning`, or no member link) falls back to a centred step, as on the dashboard.

**`/me` page.** `autoStart = !user.toursSeen.includes("my-learning") || ?tour=1`; only when the user has a member (the early "not linked" return renders no tour). Header gets a ghost button "How to add a certificate" (icon `CircleHelp`, `data-tour="my-learning-tour"`) linking `/me?tour=1`, next to the member's export links.

**Dashboard** keeps its behaviour, now reading `toursSeen.includes("dashboard")`.

## Tests

Vitest: `myLearningTourSteps(false)` has 4 steps without the AI text, `(true)` has 5 with it; `dashboardTourSteps` tests unchanged; `completeTour` rejects an unknown id without calling the RPC and revalidates the right path; `ProductTour` calls `completeTour` with its `tour` and strips `?tour=1` on `/me`; `/me` page passes `autoStart` false when seen, true with `?tour=1`, and renders no tour when not linked. pgTAP 42 as above. Browser check as for the dashboard tour.

## Left to the builder

Exact copy; icon choice; whether the header button shows text on mobile or only the icon (with `aria-label`).

## Addendum (2026-12-03): tour inside the Add certificate form

The user asked for steps inside the form too, for both the AI and the no-AI case. A spike showed driver.js popovers stay clickable while the Base UI sheet is open, so approach B's main risk did not hold.

- Tour id `add-certificate` in the same `profiles.tours_seen` list (`mark_tour_seen` accepts it).
- Starts on the first open of the Add form wherever the sheet is used (My learning, Records, dashboard); never when editing. A (?) button "How to fill this form" in the sheet header replays it.
- Steps (`addCertificateTourSteps(aiReaderEnabled, missing)`): AI card (AI on only) → kind → certificate picker (hint matches the viewer: Catalogue / Propose / ask an admin) → date → link → Evidence (AI off only: with AI on the card is the evidence upload) → Save. Six steps either way.
- The (app) layout hands `tours_seen` to client components through `ToursSeenProvider` / `useTourSeen`; no provider counts as seen. `completeTour` now revalidates the whole layout.
- `ProductTour` gains `keyboard` (off in the sheet: Esc would close the sheet too), `startDelayMs` (350 ms, waits for the slide-in before measuring) and `onClose` (ends a replay).
- Clicking the dimmed overlay ends the tour (marked seen) and leaves the sheet open.

### Add learning form

The same pattern for the Add learning sheet (tour id `add-learning`, also accepted by `mark_tour_seen`):

- Steps (`addLearningTourSteps({ goal, missing, memberPicker })`): member picker (team pages only) → An exam / A course → exam (exam goal only) → course (optional for an exam: self-study) → status → planned date → Save, which says the certificate is added from the row's menu once finished.
- `FormSheet` takes a `headerAction` for the (?) and marks its Save button `data-tour="form-save"`.
- Shared pieces in `src/features/tour/components/form-tour.tsx`: `useFormTour(tour, active)`, `FormTourButton`, `FormTour` (keys off, 350 ms start delay). `RecordSheet` uses them too.

### My skills page

A page tour on `/skills` (tour id `my-skills`), only on one's own profile where editing is allowed; a manager viewing someone else gets none.

- Steps (`mySkillsTourSteps(hasRatedSkills)`): summary KPIs → Level guide → Rate skills (or Start rating skills when empty) → quick rate → Edit (evidence) → replay button. The quick rate and Edit steps need a rated skill on screen, so they are left out before anything is rated.
- Header replay link "Skills page tour" (not "How to rate skills": it would also match the Rate skills button by name) (`/skills?tour=1`). `TourReplayButton` now takes the `target` data-tour id.
- `SkillsView` mounts `ProductTour` only while it should run; the page decides (`isOwnProfile && canEdit && (not seen || ?tour=1)`).


### E2E

Fresh accounts (seed after `db reset`, pilot invitations) have seen no tour, so the overlay would block spec clicks. `e2e/support/test.ts` exports a `test` whose page closes any tour with × through `page.addLocatorHandler`; `signIn` and `signInWithPilotPassword` register the same handler for pages from `browser.newContext()`. Specs import `test`/`expect` from `./support/test`.
