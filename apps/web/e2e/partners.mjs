// Run against a local Vite server. All API traffic is intercepted; no live CRM data is used.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(
  `${process.env.PLAYWRIGHT_DIR ?? "/tmp/citylife-browser"}/package.json`,
);
const { chromium, webkit } = require("playwright");
const partner = {
  id: 1,
  name: "Energetikus Péter",
  company: "Szakmai Partner Kft.",
  phone: "+36301234567",
  email: "partner@example.com",
  city: "Debrecen",
  area: "Hajdú-Bihar vármegye",
  categories: ["Energetikus", "Értékbecslő"],
  tags: ["tanúsítvány", "telekmegosztás"],
  createdById: "owner",
  createdByName: "Tulajdonos",
  shared: true,
  revision: 1,
  createdAt: "2026-11-14T08:00:00Z",
  updatedAt: "2026-11-14T08:00:00Z",
};
await mkdir("/tmp/partners-screenshots", { recursive: true });
for (const [name, engine, viewport] of [
  ["desktop", chromium, { width: 1440, height: 1000 }],
  ["iphone", webkit, { width: 390, height: 844 }],
]) {
  const browser = await engine.launch();
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.log("BROWSER_ERROR", e.message);
  });
  page.on("console", (message) => {
    if (message.type() === "error") console.log("BROWSER_CONSOLE", message.text());
  });
  let notes = [],
    tasks = [],
    events = [],
    personal = "";
  await page.route(/^http:\/\/127\.0\.0\.1:5173\/api\//, async (route) => {
    const url = new URL(route.request().url()),
      b = route.request().postDataJSON() ?? {};
    let data = {};
    if (route.request().method() === "POST") {
      if (b.action === "add_note")
        notes = [
          {
            id: 1,
            partnerId: 1,
            actorId: "colleague",
            actorName: "Kolléga",
            body: b.body,
            createdAt: "2026-11-14T10:00:00Z",
            editedAt: "",
            revision: 1,
            origin: "manual",
          },
        ];
      if (b.action === "personal") personal = b.notes;
      if (b.action === "edit_note")
        notes = [{ ...notes[0], body: b.body, editedAt: "2026-11-14T11:00:00Z", revision: 2 }];
      if (b.action === "create" && b.type) {
        const item = {
          ...b,
          id: 1,
          partnerId: 1,
          partnerName: partner.name,
          status: b.type === "task" ? "open" : "pending",
          revision: 1,
          startAt: b.type === "task" ? "2026-11-21T13:37:00Z" : "2026-11-21T17:00:00Z",
          localStart: b.type === "task" ? `${b.dueDate}T${b.dueTime}` : b.localStart,
        };
        if (b.type === "task") tasks = [item];
        else events = [item];
      }
      if (b.action === "status") tasks = tasks.map((t) => ({ ...t, status: b.status }));
      data = { id: 1 };
    } else if (url.pathname === "/api/crm")
      data = {
        mode: "live",
        viewer: {
          id: "colleague",
          name: "Kolléga",
          email: "colleague@example.com",
          role: "sales",
          canViewAll: false,
          canReassign: false,
          officialPhone: "",
          avatarUrl: "",
        },
        team: [],
        leads: [],
        matches: [],
        notes: [],
        assignments: [],
      };
    else if (url.pathname === "/api/partners")
      data = url.searchParams.has("id")
        ? {
            userId: "colleague",
            partner,
            personal: { notes: personal, revision: personal ? 1 : 0 },
            notes,
            categories: partner.categories,
          }
        : {
            userId: "colleague",
            partners: [partner],
            categories: partner.categories,
            hasMore: false,
            nextCursor: null,
          };
    else if (url.pathname === "/api/work") data = { userId: "colleague", tasks, events };
    else if (url.pathname === "/api/notifications")
      data = {
        userId: "colleague",
        serverNow: new Date().toISOString(),
        notifications: [],
        pending: [],
        summary: [],
        attentionCount: 0,
        unreadCount: 0,
        popupEligible: false,
        pushEndpoints: [],
      };
    else if (url.pathname === "/api/projects") data = { projects: [] };
    else if (url.pathname === "/api/office-bookings") data = { bookings: [] };
    else if (url.pathname === "/api/viewing-sms") data = { viewings: [] };
    else if (url.pathname === "/api/calendar-settings") data = { templates: [] };
    await route.fulfill({ json: data });
  });
  await page.goto("http://127.0.0.1:5173/partnerek");
  await page
    .getByRole("link", { name: /Energetikus Péter/ })
    .waitFor({ timeout: 15000 })
    .catch(async (error) => {
      console.log("PAGE_BODY", await page.locator("body").innerText());
      await page.screenshot({
        path: `/tmp/partners-screenshots/${name}-failure.png`,
        fullPage: true,
      });
      throw error;
    });
  await page.getByRole("link", { name: /Energetikus Péter/ }).click();
  await page.getByRole("heading", { name: partner.name, exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Alapadatok szerkesztése" }).count(), 0);
  await page
    .getByRole("textbox", { name: "Személyes megjegyzés", exact: true })
    .fill("Csak saját használatra");
  await page.getByRole("button", { name: "Megjegyzés mentése" }).click();
  await page
    .getByRole("textbox", { name: "Új partnertörténeti bejegyzés" })
    .fill("Telefonon egyeztettünk.");
  await page.getByRole("button", { name: "Bejegyzés mentése" }).click();
  await page.getByText("Telefonon egyeztettünk.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Bejegyzés szerkesztése" }).click();
  await page.getByRole("textbox", { name: "Bejegyzés szövege" }).fill("Egyeztetés javítva.");
  await page.getByRole("button", { name: "Mentés", exact: true }).click();
  await page.getByText("Egyeztetés javítva.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Új feladat", exact: true }).click();
  await page.getByRole("textbox", { name: "Megnevezés" }).fill("Tanúsítvány megrendelése");
  await page.getByLabel("Határidő", { exact: true }).fill("2026-11-21");
  await page.getByLabel("Időpont (óra–perc, Budapest)").fill("14:37");
  const taskBox = await page.getByRole("dialog").boundingBox();
  assert(
    taskBox.x >= 0 && taskBox.x + taskBox.width <= viewport.width + 1,
    "Timed task dialog fits viewport",
  );
  await page.getByRole("dialog").screenshot({ path: `/tmp/partners-screenshots/${name}-task.png` });
  await page.getByRole("button", { name: "Mentés", exact: true }).click();
  await page.getByText("Tanúsítvány megrendelése", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Új esemény", exact: true }).click();
  await page.getByRole("textbox", { name: "Megnevezés" }).fill("Partneres találkozó");
  await page.getByLabel("Kezdés (Budapest)").fill("2026-11-21T18:00");
  const dialog = page.getByRole("dialog");
  const box = await dialog.boundingBox();
  assert(box.x >= 0 && box.x + box.width <= viewport.width + 1, "Dialog fits viewport");
  await dialog.screenshot({ path: `/tmp/partners-screenshots/${name}-event.png` });
  await page.getByRole("button", { name: "Mentés", exact: true }).click();
  await page.getByText("Partneres találkozó", { exact: true }).waitFor();
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    "Partner card has no horizontal overflow",
  );
  await page.screenshot({ path: `/tmp/partners-screenshots/${name}-partner.png`, fullPage: true });
  await page.goto("http://127.0.0.1:5173/naptar?view=day&date=2026-11-21");
  await page.locator(".cal-partner").filter({ hasText: "Partneres találkozó" }).waitFor();
  assert((await page.locator(".cal-partner").count()) >= 2, "Task and event use partner color");
  await page.screenshot({ path: `/tmp/partners-screenshots/${name}-calendar.png`, fullPage: true });
  const timedTask = page.locator(".cal-task-time").filter({ hasText: "Tanúsítvány megrendelése" });
  assert.equal(await timedTask.count(), 1);
  assert((await timedTask.innerText()).includes("14:37"));
  await timedTask.click();
  await page.getByRole("button", { name: "Szerkesztés", exact: true }).click();
  assert.equal(await page.getByLabel("Időpont (óra–perc, Budapest)").inputValue(), "14:37");
  await page.getByRole("button", { name: "Mégse", exact: true }).click();
  assert.deepEqual(errors, [], "No browser runtime errors");
  console.log(
    `${name}: private shared-partner workspace, history editing, tasks, events, calendar and responsive dialog passed`,
  );
  await browser.close();
}
