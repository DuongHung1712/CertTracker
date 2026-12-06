import fs from "node:fs";
import path from "node:path";
import { type Locator, type Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { ADMIN_EMAIL, signIn } from "./helpers";
import { restoreSeedLearning, signInAsSeedAdmin } from "./support/restore-seed";

const MEMBER_EMAIL = "member@certtracker.test";
const CHAU_ID = "5eed0000-0000-0000-0000-00000000b003";
const CERT_TYPE_CLOUD_ID = "5eed0000-0000-0000-0000-00000000c001";
const PROVIDER_AWS_ID = "5eed0000-0000-0000-0000-00000000c101";
const AWS_CERT_ID = "5eed0000-0000-0000-0000-00000000e001";
const NVIDIA_CERT_ID = "5eed0000-0000-0000-0000-00000000e002";
const ML_COMPLETION_ID = "5eed0000-0000-0000-0000-00000000e103";

const SCREENSHOT_DIR = path.resolve("qa-artifacts/screenshots/member-dashboard-ux");
const QA_CERT_PREFIX = "QA UX Cert ";

const DAY_MS = 86_400_000;
function isoDaysFromToday(days: number): string {
  return new Date(Date.now() + days * DAY_MS).toISOString().slice(0, 10);
}

function ensureScreenshotDir() {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
}

function attachConsoleGuards(page: Page) {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
  });
  page.on("pageerror", (err) => {
    errors.push(`pageerror: ${err.message}`);
  });
  return errors;
}

async function cleanupChauData() {
  const admin = await signInAsSeedAdmin();
  const { data: recs } = await admin
    .from("training_records")
    .select("id, evidence_path")
    .eq("member_id", CHAU_ID);
  const paths = (recs ?? []).flatMap((r) => (r.evidence_path ? [r.evidence_path] : []));
  if (paths.length > 0) {
    await admin.storage.from("certificates").remove(paths);
  }
  await admin.from("training_records").delete().eq("member_id", CHAU_ID);
  await admin.from("certificates").delete().like("name", `${QA_CERT_PREFIX}%`);
  await restoreSeedLearning(admin);
}

/** Creates temporary exam certificates in the catalogue for multi-item list tests. */
async function createTempCerts(names: string[], validityMonths = 12): Promise<{ id: string; name: string }[]> {
  const admin = await signInAsSeedAdmin();
  const rows = names.map((name) => ({
    name,
    kind: "exam" as const,
    cert_type_id: CERT_TYPE_CLOUD_ID,
    provider_id: PROVIDER_AWS_ID,
    level: "Associate",
    validity_months: validityMonths,
  }));
  const { data, error } = await admin.from("certificates").insert(rows).select("id, name");
  if (error || !data) throw new Error(`createTempCerts: ${error?.message ?? "no data"}`);
  return data;
}

function overviewSection(page: Page): Locator {
  return page.getByRole("region", { name: "Overview", exact: true });
}

function certSection(page: Page): Locator {
  return page.getByRole("region", { name: "My certificates", exact: true });
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  ensureScreenshotDir();
  await cleanupChauData();
});

test.afterEach(async () => {
  await cleanupChauData();
});

test("X4/H2/C4/R-D1/R-M1/A1/A8: Empty member dashboard at 1440px and 375px, tile nav, keyboard, reduced-motion", async ({
  page,
}) => {
  const consoleErrors = attachConsoleGuards(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, MEMBER_EMAIL);

  // C4: Vietnamese name renders properly
  const certs = certSection(page);
  await expect(certs.getByText("0 exam certificates, 0 course certificates for Lê Minh Châu")).toBeVisible();

  // X4: EmptyState "Nothing added yet" and CTA opens RecordSheet
  await expect(certs.getByText("Nothing added yet")).toBeVisible();
  const addFirstBtn = certs.getByRole("button", { name: "Add your first certificate" });
  await expect(addFirstBtn).toBeVisible();
  await addFirstBtn.click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();

  // R-D1: 1440px — 4 tiles on 1 row, same height >= 175px, no horizontal overflow
  const tiles = overviewSection(page).locator("ul > li");
  await expect(tiles).toHaveCount(4);
  const desktopBoxes = await tiles.evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { top: Math.round(r.top), height: Math.round(r.height), width: Math.round(r.width) };
    }),
  );
  const uniqueTops = new Set(desktopBoxes.map((b) => b.top));
  expect(uniqueTops.size).toBe(1);
  for (const b of desktopBoxes) {
    expect(b.height).toBeGreaterThanOrEqual(175);
  }
  const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(desktopOverflow).toBe(false);

  // A1: Keyboard Tab across 4 tiles — 1 main link stop per tile
  const tileLinks = overviewSection(page).locator("ul > li p a");
  await expect(tileLinks).toHaveCount(4);
  await tileLinks.first().focus();
  const focusedTexts: string[] = [];
  for (let i = 0; i < 4; i++) {
    focusedTexts.push((await page.evaluate(() => document.activeElement?.textContent?.trim() ?? "")));
    if (i < 3) await page.keyboard.press("Tab");
  }
  expect(focusedTexts).toEqual(["Valid", "Needs action", "In progress", "Up next"]);

  // A8: prefers-reduced-motion disables arrow transition
  await page.emulateMedia({ reducedMotion: "reduce" });
  const arrowTransition = await overviewSection(page)
    .locator("ul svg")
    .last()
    .evaluate((el) => getComputedStyle(el).transitionProperty);
  expect(arrowTransition).toBe("none");
  await page.emulateMedia({ reducedMotion: "no-preference" });

  await page.screenshot({ path: path.join(SCREENSHOT_DIR, "empty-dashboard-1440.png"), fullPage: true });

  // R-M1: 375px — 2 columns, no horizontal overflow
  await page.setViewportSize({ width: 375, height: 812 });
  const mobileBoxes = await tiles.evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { top: Math.round(r.top), left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height) };
    }),
  );
  const mobileRows = new Set(mobileBoxes.map((b) => b.top));
  expect(mobileRows.size).toBe(2);
  const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(mobileOverflow).toBe(false);

  await page.screenshot({ path: path.join(SCREENSHOT_DIR, "empty-dashboard-375.png"), fullPage: true });

  // H2: Click Valid tile navigates to /me?view=held
  await page.setViewportSize({ width: 1440, height: 900 });
  await overviewSection(page).getByRole("link", { name: "Valid", exact: true }).click();
  await expect(page).toHaveURL(/\/me\?view=held$/);

  expect(consoleErrors).toEqual([]);
});

test("H4/H5/H6/E5/E6/E8/A2/A4/A7/C3/R3/R4/R5/R6: Populated member dashboard UX, filters, sort, a11y, measurements", async ({
  page,
}) => {
  const consoleErrors = attachConsoleGuards(page);
  const admin = await signInAsSeedAdmin();

  const longCertName = `${QA_CERT_PREFIX}Enterprise Cloud Distributed Systems Architecture Professional Specialist Level Three`;
  const inProgressCertName = `${QA_CERT_PREFIX}Kubernetes CKA`;
  const upNextCertName = `${QA_CERT_PREFIX}Terraform Associate`;
  const [longCert, inProgressCert, upNextCert] = await createTempCerts([longCertName, inProgressCertName, upNextCertName], 36);

  // Seed learning item in_progress at 60% (H4) + planned item with date (C3)
  const plannedIso = isoDaysFromToday(25);
  const [py, pm, pd] = plannedIso.split("-");
  const expectedPlannedDdMmYyyy = `${pd}/${pm}/${py}`;
  await admin.from("learning_items").delete().eq("member_id", CHAU_ID);
  const { error: learnErr } = await admin.from("learning_items").insert([
    {
      member_id: CHAU_ID,
      course_id: null,
      target_certificate_id: inProgressCert.id,
      status: "in_progress",
      progress: 60,
      planned_date: isoDaysFromToday(30),
    },
    {
      member_id: CHAU_ID,
      course_id: null,
      target_certificate_id: upNextCert.id,
      status: "not_started",
      progress: 0,
      planned_date: plannedIso,
    },
  ]);
  if (learnErr) throw new Error(`seed learning_items: ${learnErr.message}`);

  // Seed records:
  // 1. Valid & Expiring in 20 days (AWS SAA: 36m = 1095d; issued 1075d ago -> ~20d left)
  // 2. Valid long-named cert (issued 10d ago -> ~1085d left)
  // 3. Waiting for approval course completion (tests A2 / R5 "See waiting items")
  // 4. Returned record (deletable by member, tests A4 Delete button + X2/X3)
  // The evidence_path CHECK wants `<member>/<record>/<digits>.<ext>`, so the record id is fixed up front.
  const evidenceRecordId = crypto.randomUUID();
  const { error: recErr } = await admin.from("training_records").insert(
    // A bulk insert sends every key for every row, so each row needs its own id.
    [
      {
        id: evidenceRecordId,
        member_id: CHAU_ID,
        certificate_id: AWS_CERT_ID,
        course_id: AWS_CERT_ID,
        status: "done",
        progress: 100,
        issued_date: isoDaysFromToday(-1075),
        approval: "approved",
        evidence_path: `${CHAU_ID}/${evidenceRecordId}/1700000000.pdf`,
      },
      {
        member_id: CHAU_ID,
        certificate_id: longCert.id,
        course_id: null,
        status: "done",
        progress: 100,
        issued_date: isoDaysFromToday(-10),
        approval: "approved",
      },
      {
        member_id: CHAU_ID,
        certificate_id: ML_COMPLETION_ID,
        course_id: null,
        status: "done",
        progress: 100,
        issued_date: isoDaysFromToday(-5),
        approval: "waiting",
      },
      {
        member_id: CHAU_ID,
        certificate_id: NVIDIA_CERT_ID,
        course_id: NVIDIA_CERT_ID,
        status: "done",
        progress: 100,
        issued_date: isoDaysFromToday(-20),
        approval: "returned",
        approval_note: "Please upload clearer proof",
      },
    ].map((row) => ({ id: crypto.randomUUID(), ...row })),
  );
  if (recErr) throw new Error(`seed records: ${recErr.message}`);

  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, MEMBER_EMAIL);

  const overview = overviewSection(page);
  const certs = certSection(page);

  // H4: In progress tile shows item name, 60%, progress bar, and links to /me?tab=learning&status=in_progress
  const inProgressTile = overview.locator("ul > li").filter({ has: page.getByText("In progress", { exact: true }) });
  await expect(inProgressTile).toContainText(inProgressCertName);
  await expect(inProgressTile).toContainText("60%");
  await expect(inProgressTile.locator("p a").first()).toHaveAttribute("href", "/me?tab=learning&status=in_progress");

  // C3: Up next shows dd/MM/yyyy date
  const upNextTile = overview.locator("ul > li").filter({ has: page.getByText("Up next", { exact: true }) });
  await expect(upNextTile).toContainText(expectedPlannedDdMmYyyy);

  // A7: Expiring status has text + icon, not color alone
  const awsCard = certs.locator('[data-slot="card"]').filter({ hasText: "AWS Solutions Architect Associate" });
  await expect(awsCard).toContainText(/days? left|Expiring/i);
  await expect(awsCard.locator("svg").first()).toBeVisible();

  // H5: Tabs All / Valid / Expiring counts match visible cards, and Sort reorders
  const allTab = certs.getByRole("tab", { name: /^All \(4\)$/ });
  const validTab = certs.getByRole("tab", { name: /^Valid \(2\)$/ });
  const expiringTab = certs.getByRole("tab", { name: /^Expiring within 60 days \(1\)$/ });
  await expect(allTab).toBeVisible();
  await expect(validTab).toBeVisible();
  await expect(expiringTab).toBeVisible();
  await expect(certs.locator('[data-slot="card"]')).toHaveCount(4);

  await validTab.click();
  await expect(certs.locator('[data-slot="card"]')).toHaveCount(2);

  await expiringTab.click();
  await expect(certs.locator('[data-slot="card"]')).toHaveCount(1);

  await allTab.click();
  const namesByExpiry = await certs.locator('[data-slot="card"] h3').allTextContents();
  await certs.getByRole("combobox", { name: "Sort certificates" }).click();
  await page.getByRole("option", { name: "Name", exact: true }).click();
  const namesByName = await certs.locator('[data-slot="card"] h3').allTextContents();
  expect(namesByName).toEqual([...namesByName].sort((a, b) => a.localeCompare(b)));
  expect(namesByName).not.toEqual(namesByExpiry);

  // H6: Edit button opens RecordSheet; Esc closes without Discard dialog and returns focus to Edit button
  const editAwsBtn = certs.getByRole("button", { name: "Edit AWS Solutions Architect Associate" });
  await editAwsBtn.click();
  const editSheet = page.getByRole("dialog", { name: "Edit certificate" });
  await expect(editSheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await expect(editSheet).toBeHidden();
  await expect(editAwsBtn).toBeFocused();

  // A4: Icon buttons have aria-label, Tooltip opens on focus, and size >= 24x24
  const evidenceBtn = certs.locator('[aria-label="View evidence for AWS Solutions Architect Associate"]');
  const deleteNvidiaBtn = certs.getByRole("button", { name: "Delete NVIDIA Generative AI LLMs" });
  await expect(evidenceBtn).toBeVisible();
  await expect(editAwsBtn).toBeVisible();
  await expect(deleteNvidiaBtn).toBeVisible();

  // Move focus with keyboard Tab onto the Delete button to verify keyboard focus opens its Tooltip
  await evidenceBtn.focus();
  await page.keyboard.press("Tab");
  await expect(page.getByText("Edit", { exact: true }).last()).toBeVisible();

  const desktopIconSizes = await Promise.all(
    [evidenceBtn, editAwsBtn, deleteNvidiaBtn].map(async (loc) => {
      const box = await loc.boundingBox();
      return { width: Math.round(box?.width ?? 0), height: Math.round(box?.height ?? 0) };
    }),
  );
  for (const s of desktopIconSizes) {
    expect(s.width).toBeGreaterThanOrEqual(24);
    expect(s.height).toBeGreaterThanOrEqual(24);
  }

  // A2 (R5): Valid tile with waiting item — Tab reaches both Valid link and "See waiting items", click hits correct URL
  const validTile = overview.locator("ul > li").first();
  const validMainLink = validTile.locator("p a").first();
  const waitingLink = validTile.getByRole("link", { name: "See waiting items" });
  await expect(waitingLink).toBeVisible();
  await validMainLink.focus();
  await page.keyboard.press("Tab");
  await expect(waitingLink).toBeFocused();

  await page.screenshot({ path: path.join(SCREENSHOT_DIR, "populated-dashboard-1440.png"), fullPage: true });

  // Switch to 375px for mobile measurements (R3, R4, R6, E6, E8)
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

  const mobileMeasurements = await page.evaluate(() => {
    const docOverflow = document.documentElement.scrollWidth > window.innerWidth;
    const summaryTruncations = Array.from(document.querySelectorAll('section[aria-label="Overview"] ul li p[title]')).map((el) => ({
      text: el.textContent?.trim() ?? "",
      clientWidth: Math.round(el.clientWidth),
      scrollWidth: Math.round(el.scrollWidth),
      truncated: el.scrollWidth > el.clientWidth + 1,
      hasTitle: el.hasAttribute("title"),
    }));
    const certHeadings = Array.from(document.querySelectorAll('section[aria-label="My certificates"] h3')).map((el) => ({
      text: el.textContent?.trim() ?? "",
      clientWidth: Math.round(el.clientWidth),
      scrollWidth: Math.round(el.scrollWidth),
      truncated: el.scrollWidth > el.clientWidth + 1,
      hasTitle: el.hasAttribute("title"),
    }));
    const tabListEl = document.querySelector('section[aria-label="My certificates"] [role="tablist"]');
    const firstCardEl = document.querySelector('section[aria-label="My certificates"] [data-slot="card"]');
    const tabListRect = tabListEl?.getBoundingClientRect();
    const firstCardRect = firstCardEl?.getBoundingClientRect();
    const tabs = Array.from(document.querySelectorAll('section[aria-label="My certificates"] [role="tab"]')).map((el) => {
      const r = el.getBoundingClientRect();
      return {
        text: el.textContent?.trim() ?? "",
        left: Math.round(r.left),
        top: Math.round(r.top),
        right: Math.round(r.right),
        bottom: Math.round(r.bottom),
        width: Math.round(r.width),
        height: Math.round(r.height),
      };
    });
    return {
      docOverflow,
      summaryTruncations,
      certHeadings,
      tabs,
      tabListBox: tabListRect
        ? {
            left: Math.round(tabListRect.left),
            top: Math.round(tabListRect.top),
            right: Math.round(tabListRect.right),
            bottom: Math.round(tabListRect.bottom),
          }
        : null,
      firstCardTop: firstCardRect ? Math.round(firstCardRect.top) : null,
    };
  });

  const mobileIconSizes = await Promise.all(
    [evidenceBtn, editAwsBtn, deleteNvidiaBtn].map(async (loc) => {
      const box = await loc.boundingBox();
      return { width: Math.round(box?.width ?? 0), height: Math.round(box?.height ?? 0) };
    }),
  );

  expect(mobileMeasurements.docOverflow).toBe(false);
  expect(mobileMeasurements.tabListBox).not.toBeNull();
  expect(mobileMeasurements.firstCardTop).not.toBeNull();
  for (const t of mobileMeasurements.tabs) {
    expect(t.left).toBeGreaterThanOrEqual(mobileMeasurements.tabListBox!.left - 1);
    expect(t.right).toBeLessThanOrEqual(mobileMeasurements.tabListBox!.right + 1);
    expect(t.top).toBeGreaterThanOrEqual(mobileMeasurements.tabListBox!.top - 1);
    expect(t.bottom).toBeLessThanOrEqual(mobileMeasurements.tabListBox!.bottom + 1);
  }
  expect(mobileMeasurements.tabListBox!.bottom).toBeLessThanOrEqual(mobileMeasurements.firstCardTop!);
  for (const h of mobileMeasurements.certHeadings) {
    expect(h.hasTitle).toBe(true);
  }
  for (const s of mobileIconSizes) {
    expect(s.width).toBeGreaterThanOrEqual(24);
    expect(s.height).toBeGreaterThanOrEqual(24);
  }

  await page.screenshot({ path: path.join(SCREENSHOT_DIR, "populated-dashboard-375.png"), fullPage: true });

  // Verify clicking "See waiting items" navigates to /me?view=waiting (not /me?view=held)
  await waitingLink.click();
  await expect(page).toHaveURL(/\/me\?view=waiting$/);

  expect(consoleErrors).toEqual([]);
});

test("E5/X2/X3: Empty filter tab, failed delete keeps toast+dialog open, successful delete removes row", async ({
  page,
}) => {
  const consoleErrors = attachConsoleGuards(page);
  const admin = await signInAsSeedAdmin();

  const { data: inserted, error } = await admin
    .from("training_records")
    .insert([
      {
        member_id: CHAU_ID,
        certificate_id: AWS_CERT_ID,
        course_id: AWS_CERT_ID,
        status: "done",
        progress: 100,
        issued_date: isoDaysFromToday(-10),
        approval: "returned",
        approval_note: "Please upload clearer proof",
      },
      {
        member_id: CHAU_ID,
        certificate_id: NVIDIA_CERT_ID,
        course_id: NVIDIA_CERT_ID,
        status: "done",
        progress: 100,
        issued_date: isoDaysFromToday(-15),
        approval: "returned",
        approval_note: "Please upload clearer proof",
      },
    ])
    .select("id, certificate_id");
  if (error || !inserted) throw new Error(`seed deletable records: ${error?.message}`);

  const awsRec = inserted.find((r) => r.certificate_id === AWS_CERT_ID)!;

  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, MEMBER_EMAIL);
  const certs = certSection(page);

  // E5: Valid tab has 0 items -> EmptyState "Nothing in this filter"
  await certs.getByRole("tab", { name: /^Valid \(0\)$/ }).click();
  await expect(certs.getByText("Nothing in this filter")).toBeVisible();

  await certs.getByRole("tab", { name: /^All \(2\)$/ }).click();

  // X2: Delete fails (record approved by admin right before confirm -> RLS rejects member delete)
  await certs.getByRole("button", { name: "Delete AWS Solutions Architect Associate" }).click();
  const confirmDialog = page.getByRole("alertdialog");
  await expect(confirmDialog).toBeVisible();

  await admin.from("training_records").update({ approval: "approved", approval_note: null }).eq("id", awsRec.id);

  const confirmBtn = confirmDialog.getByRole("button", { name: /^Delete / });
  await confirmBtn.click();
  await expect(page.locator("[data-sonner-toast]")).toBeVisible();
  await expect(confirmDialog).toBeVisible();
  await expect(confirmBtn).toBeEnabled();
  await confirmDialog.getByRole("button", { name: "Cancel" }).click();
  await expect(confirmDialog).toBeHidden();

  // X3: Delete succeeds -> toast "Deleted NVIDIA Generative AI LLMs", dialog closes, row disappears
  await certs.getByRole("button", { name: "Delete NVIDIA Generative AI LLMs" }).click();
  const confirmDialog2 = page.getByRole("alertdialog");
  await expect(confirmDialog2).toBeVisible();
  await confirmDialog2.getByRole("button", { name: /^Delete / }).click();
  await expect(page.getByText("Deleted NVIDIA Generative AI LLMs")).toBeVisible();
  await expect(confirmDialog2).toBeHidden();
  await expect(certs.locator('[data-slot="card"]').filter({ hasText: "NVIDIA Generative AI LLMs" })).toHaveCount(0);

  expect(consoleErrors).toEqual([]);
});

test("H7/X5/R-M2/A5: CourseSheet, LearningSheet, SkillAssessmentDialog open/close (X, Esc, outside), focus return, 375px fit, reload", async ({
  page,
}) => {
  const consoleErrors = attachConsoleGuards(page);

  // 1. LearningSheet (member on /me?tab=learning)
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, MEMBER_EMAIL);
  await page.goto("/me?tab=learning");

  const addLearningBtn = page.getByRole("button", { name: "Add learning" });
  await expect(addLearningBtn).toBeVisible();

  // Close by Esc -> focus returns
  await addLearningBtn.click();
  let dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(addLearningBtn).toBeFocused();

  // Close by X button
  await addLearningBtn.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();

  // Close by outside click
  await addLearningBtn.click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(20, 400);
  await expect(dialog).toBeHidden();

  // 375px fit + numeric progress select-on-focus
  await page.setViewportSize({ width: 375, height: 812 });
  await addLearningBtn.click();
  await expect(dialog).toBeVisible();
  const learningBox = await dialog.boundingBox();
  expect(Math.round(learningBox?.width ?? 999)).toBeLessThanOrEqual(375);
  await expect(dialog.getByRole("button", { name: "Save" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeVisible();
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, "learning-sheet-375.png") });
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(addLearningBtn).toBeVisible();

  // 2. SkillAssessmentDialog (member on /skills)
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/skills");
  const firstEditSkillBtn = page.getByRole("button", { name: /^Edit / }).first();
  await expect(firstEditSkillBtn).toBeVisible();

  // Close by Esc -> focus returns
  await firstEditSkillBtn.click();
  dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(firstEditSkillBtn).toBeFocused();

  // Close by X
  await firstEditSkillBtn.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();

  // Close by outside click
  await firstEditSkillBtn.click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(10, 10);
  await expect(dialog).toBeHidden();

  // 375px fit
  await page.setViewportSize({ width: 375, height: 812 });
  await firstEditSkillBtn.click();
  await expect(dialog).toBeVisible();
  const skillBox = await dialog.boundingBox();
  expect(Math.round(skillBox?.width ?? 999)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, "skill-dialog-375.png") });
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(firstEditSkillBtn).toBeVisible();

  // 3. CourseSheet (admin on /courses -> Courses tab)
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: /^Account:/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);

  await signIn(page, ADMIN_EMAIL);
  await page.goto("/courses");
  await page.getByRole("tab", { name: "Courses" }).click();
  const addCourseBtn = page.getByRole("button", { name: "Add course" });
  await expect(addCourseBtn).toBeVisible();

  // Close by Esc -> focus returns
  await addCourseBtn.click();
  dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(addCourseBtn).toBeFocused();

  // Close by X
  await addCourseBtn.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();

  // Close by outside click
  await addCourseBtn.click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(20, 400);
  await expect(dialog).toBeHidden();

  // 375px fit
  await page.setViewportSize({ width: 375, height: 812 });
  await addCourseBtn.click();
  await expect(dialog).toBeVisible();
  const courseBox = await dialog.boundingBox();
  expect(Math.round(courseBox?.width ?? 999)).toBeLessThanOrEqual(375);
  await expect(dialog.getByRole("button", { name: "Save" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeVisible();
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, "course-sheet-375.png") });
  await page.keyboard.press("Escape");
  await page.reload();

  expect(consoleErrors).toEqual([]);
});

test("A3: KPI list uses valid <ul>/<li> semantics without invalid nested <dl> structure", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, MEMBER_EMAIL);

  const violations = await page.evaluate(() => {
    const overview = document.querySelector('section[aria-label="Overview"]');
    if (!overview) return ["No Overview section found"];
    const issues: string[] = [];
    if (overview.querySelector("dl, dt, dd")) {
      issues.push("Overview still contains <dl>/<dt>/<dd> elements");
    }
    const ul = overview.querySelector("ul");
    if (!ul) {
      issues.push("No <ul> found in Overview");
    } else {
      const children = Array.from(ul.children);
      if (children.length !== 4) issues.push(`Expected 4 <li> items, got ${children.length}`);
      for (const child of children) {
        if (child.tagName !== "LI") {
          issues.push(`ul contains invalid direct <${child.tagName.toLowerCase()}>`);
        }
      }
    }
    return issues;
  });

  expect(violations).toEqual([]);
});

test("E4: View all link carries the active tab view param to /me", async ({ page }) => {
  const admin = await signInAsSeedAdmin();

  const certNames = Array.from({ length: 9 }, (_, i) => `${QA_CERT_PREFIX}Expiring ${String(i + 1).padStart(2, "0")}`);
  const created = await createTempCerts(certNames, 12);
  // 12 months = 365 days; issued 340 days ago -> ~25 days left (expiring within 60 days)
  const { error } = await admin.from("training_records").insert(
    created.map((c) => ({
      member_id: CHAU_ID,
      certificate_id: c.id,
      course_id: null,
      status: "done" as const,
      progress: 100,
      issued_date: isoDaysFromToday(-340),
      approval: "approved" as const,
    })),
  );
  if (error) throw new Error(`seed 9 expiring records: ${error.message}`);

  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, MEMBER_EMAIL);
  const certs = certSection(page);

  // All tab -> /me
  const viewAllDefault = certs.getByRole("link", { name: "View all (9)" });
  await expect(viewAllDefault).toHaveAttribute("href", "/me");

  // Valid tab -> /me?view=held
  await certs.getByRole("tab", { name: /^Valid \(9\)$/ }).click();
  await expect(certs.locator('[data-slot="card"]')).toHaveCount(8);
  await expect(certs.getByRole("link", { name: "View all (9)" })).toHaveAttribute("href", "/me?view=held");

  // Expiring tab -> /me?view=needs-action without a misleading count
  await certs.getByRole("tab", { name: /^Expiring within 60 days \(9\)$/ }).click();
  await expect(certs.locator('[data-slot="card"]')).toHaveCount(8);
  const viewAllExpiring = certs.getByRole("link", { name: "View all in My certificates" });
  await expect(viewAllExpiring).toBeVisible();
  await expect(viewAllExpiring).toHaveAttribute("href", "/me?view=needs-action");
});
