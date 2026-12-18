// Optional: PLAYWRIGHT_MODULE=/tmp/citylife-browser/node_modules/playwright/index.mjs node tools/history-edit.test.mjs
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const { chromium, webkit } = await import(
  process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : "playwright"
);
const server = spawn(
  "pnpm",
  ["--filter", "@crm/web", "exec", "vite", "--host", "127.0.0.1", "--port", "5173"],
  { stdio: "ignore" },
);
const viewer = {
  id: "anna",
  name: "Teszt Anna",
  email: "anna@example.test",
  role: "sales",
  canViewAll: false,
  canReassign: false,
  officialPhone: "",
  senderEmail: "",
  avatarUrl: "",
};
const lead = {
  id: 1,
  name: "Teszt Ügyfél",
  phone: "",
  email: "",
  address: "",
  addressMode: "formal",
  knownDetails: "",
  inquiryReason: "",
  propertyType: "Lakás",
  propertySubtype: "Tégla",
  location: "",
  budget: "",
  city: "Debrecen",
  district: "",
  minBudget: "",
  maxBudget: "",
  minArea: "",
  roomCount: "2",
  bedroomCount: "",
  floorPreference: "",
  condition: "",
  requiredConditions: "",
  preferredConditions: "",
  livingRoomRequired: false,
  elevatorRequired: false,
  balconyRequired: false,
  searchCityLife: true,
  searchPrivate: false,
  searchCompetitor: false,
  source: "Telefon",
  status: "open",
  ownerId: "anna",
  ownerName: "Teszt Anna",
  createdById: "anna",
  createdByName: "Teszt Anna",
  nextFollowUpAt: "",
  nextFollowUpNote: "",
  closedReason: "",
  closedAt: "",
  createdAt: "2026-01-02T10:00:00Z",
  updatedAt: "2026-01-02T10:00:00Z",
};
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try {
      ready = (await fetch("http://127.0.0.1:5173/")).ok;
    } catch {
      /* starting */
    }
    if (ready) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  assert(ready);
  await mkdir("history-browser-artifacts", { recursive: true });
  for (const [name, engine] of [
    ["chromium", chromium],
    ["webkit", webkit],
  ]) {
    const browser = await engine.launch();
    try {
      for (const viewport of [
        { width: 390, height: 844 },
        { width: 1280, height: 800 },
      ]) {
        const page = await browser.newPage({
          viewport,
          isMobile: viewport.width < 500,
          hasTouch: true,
        });
        const own = {
          id: 12,
          leadId: 1,
          matchId: null,
          kind: "note",
          origin: "manual",
          body: "Saját régi bejegyzés",
          actorId: "anna",
          actorName: "Teszt Anna",
          createdAt: "2026-01-02T10:00:00Z",
          editedAt: "",
        };
        const notes = [
          own,
          {
            ...own,
            id: 13,
            actorId: "other",
            actorName: "Másik kolléga",
            body: "Másik kolléga jegyzete",
          },
          { ...own, id: 14, origin: "system", body: "Automatikus napló" },
        ];
        const snapshot = () => ({
          mode: "live",
          viewer,
          leads: [lead],
          notes,
          matches: [],
          assignments: [],
          team: [],
        });
        let fail = false;
        let writes = 0;
        await page.route("http://127.0.0.1:5173/api/**", async (route) => {
          const path = new URL(route.request().url()).pathname;
          let payload = {
            enabled: false,
            viewings: [],
            matches: [],
            documents: [],
            statements: [],
            commitments: [],
            bookings: [],
            team: [],
            properties: [],
            projects: [],
          };
          if (path === "/api/crm") {
            if (route.request().method() === "POST") {
              const body = route.request().postDataJSON();
              assert.equal(body.action, "edit_note");
              assert.equal(body.noteId, own.id);
              writes++;
              if (fail) {
                await route.fulfill({
                  status: 409,
                  json: { error: "A bejegyzés időközben megváltozott." },
                });
                return;
              }
              assert.equal(body.expectedBody, own.body);
              own.body = body.body;
              own.editedAt = "2026-11-14T10:00:00Z";
            }
            payload = snapshot();
          }
          if (path === "/api/notifications")
            payload = {
              userId: "anna",
              serverNow: "2026-11-14T06:00:00Z",
              summary: [],
              pending: [],
              notifications: [],
              attentionCount: 0,
              unreadCount: 0,
              popupEligible: false,
              snoozedUntil: "",
              pushEndpoints: [],
            };
          await route.fulfill({ json: payload });
        });
        await page.goto("http://127.0.0.1:5173/ugyfelek/1");
        const edit = page.getByRole("button", { name: "Bejegyzés szerkesztése", exact: true });
        await edit.waitFor();
        assert.equal(await edit.count(), 1, "Only the author's manual note has a pencil");
        const row = edit.locator("xpath=ancestor::li");
        const originalDate = await row.locator("small").first().textContent();
        await edit.click();
        const form = page.getByRole("form", { name: "Bejegyzés szerkesztése", exact: true });
        await form.getByRole("textbox").fill("Elvetendő piszkozat");
        await form.getByRole("button", { name: "Mégse", exact: true }).click();
        assert.equal(writes, 0);
        await edit.click();
        const input = form.getByRole("textbox");
        assert.equal(await input.inputValue(), "Saját régi bejegyzés");
        await input.fill("Javított saját bejegyzés\nMásodik sor");
        await form.getByRole("button", { name: "Mentés", exact: true }).click();
        await form.waitFor({ state: "hidden" });
        await page.getByText("Javított saját bejegyzés Második sor", { exact: true }).waitFor();
        assert.equal(await row.locator("small").first().textContent(), originalDate);
        assert.equal(await edit.count(), 1);
        await edit.click();
        fail = true;
        await input.fill("Megőrzendő piszkozat");
        await form.getByRole("button", { name: "Mentés", exact: true }).click();
        await form.getByRole("alert").waitFor();
        assert.equal(await input.inputValue(), "Megőrzendő piszkozat");
        await form.scrollIntoViewIfNeeded();
        const box = await input.boundingBox();
        assert(
          box.x >= 0 && box.x + box.width <= viewport.width + 1,
          "Mobile editor must fit the screen",
        );
        await page.screenshot({ path: `history-browser-artifacts/${name}-${viewport.width}.png` });
        await page.close();
        console.log(
          `PASS ${name} ${viewport.width}x${viewport.height}: author-only pencil, prefill, cancel, save, date, conflict draft, mobile bounds`,
        );
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.kill("SIGTERM");
}
